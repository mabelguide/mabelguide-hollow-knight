import type { InputFile } from '@mabelguide/sdk';
import {
    ASSET_LIMITS,
    assetWasmFunctions,
    BytesInputSet,
    InputSet,
    WasmInstances,
} from '@mabelguide/sdk/host';
import { compileModule, MODULE } from '../../tools/build-wasm.mjs';

/* The plugin's WebAssembly outside the sandbox: compiled from its source, and run by the core's own
 * host over the core's own checked reads, so that what the core would refuse is refused here. */

const CALL_MS = 60_000;
let compiled: Promise<Uint8Array<ArrayBuffer>> | null = null;

/** These files as asset code gets them; the module reads them until the next call. */
export const wasmInputs = (files: ReadonlyMap<string, Uint8Array>): Promise<InputFile[]> =>
    handOver(new BytesInputSet([...files].map(([name, bytes]) => ({ name, bytes }))));

/** The same with the files of a folder, by their paths. */
export const wasmFolder = (folder: string, paths: readonly string[]): Promise<InputFile[]> =>
    handOver(new InputSet(paths, folder));

async function handOver(set: BytesInputSet | InputSet): Promise<InputFile[]> {
    compiled ??= compileModule();
    const instances = new WasmInstances(
        {
            modules: [{ file: MODULE, bytes: await compiled }],
            functions: assetWasmFunctions(set),
            maxMemoryBytes: ASSET_LIMITS.wasmMemoryBytes,
            maxReadBytes: ASSET_LIMITS.maxReadBytes,
        },
        () => undefined,
    );
    Reflect.set(globalThis, '__gsWasm', {
        call: (file: string, fn: string, ...args: number[]) =>
            instances.call(file, fn, args, CALL_MS),
        read: (file: string, ptr: number, length: number) =>
            instances.read(file, ptr, length, CALL_MS),
        write: (file: string, ptr: number, bytes: ArrayBuffer) => {
            instances.write(file, ptr, new Uint8Array(bytes), CALL_MS);
        },
        memoryBytes: (file: string) => instances.memoryBytes(file, CALL_MS),
    });
    return set.describe().map(({ handle, name, size }) => ({
        handle,
        name,
        size,
        read: (offset, length) => set.read(handle, offset, length),
    }));
}
