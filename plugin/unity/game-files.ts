import type { InputFile } from '@mabelguide/sdk';
import type { ByteReader, ObjectRef } from './byte-reader.js';
import { need } from './need.js';
import { CLASS, SerializedFile, type FileStore } from './serialized-file.js';

/** An object in a named file. */
export interface FoundObject {
    readonly file: SerializedFile;
    readonly id: number;
}

/* a MonoBehaviour starts with its GameObject, a padded enabled flag and its script */
const BEHAVIOUR_HEADER_BYTES = 28;
const HASH_BYTES = 16;

export const GAME_MANAGERS = 'globalgamemanagers';

/* where the engine keeps its own things: no file of the game's folder */
const ENGINES = 'Library/';

const baseName = (path: string): string => path.split('/').at(-1) ?? path;

/** The game's loose files as Unity names them: scenes by name, scripts by class. */
export class UnityGame implements FileStore {
    private readonly inputs: ReadonlyMap<string, InputFile>;
    private readonly levels: ReadonlyMap<string, number>;
    private readonly files = new Map<string, SerializedFile>();
    private readonly scriptNames = new Map<string, string>();

    constructor(inputs: readonly InputFile[]) {
        this.inputs = new Map(inputs.map(i => [baseName(i.name), i]));
        const managers = this.file(GAME_MANAGERS);
        const r = managers.reader(managers.onlyOf(CLASS.buildSettings));
        const paths = Array.from({ length: r.i32() }, () => r.string());
        this.levels = new Map(paths.map((path, i) => [baseName(path).replace(/\.unity$/, ''), i]));
    }

    sizeOf(name: string): number {
        return this.input(name).size;
    }
    read(name: string, offset: number, length: number): Uint8Array {
        return this.input(name).read(offset, length);
    }
    /** What the plugin's WebAssembly reads a file by. */
    handleOf(name: string): number {
        return need(this.input(name).handle, () => `${name} can't be read by WebAssembly`);
    }
    private input(name: string): InputFile {
        return need(this.inputs.get(name), () => `the game folder has no ${name}`);
    }

    hasScene(name: string): boolean {
        return this.levels.has(name);
    }

    /** A shared file, kept once opened. */
    file(name: string): SerializedFile {
        const held = this.files.get(name) ?? new SerializedFile(this, name);
        this.files.set(name, held);
        return held;
    }

    /** A scene's file, read whole and not kept: there are hundreds. */
    scene(name: string): SerializedFile {
        const level = need(this.levels.get(name), () => `the game has no scene ${name}`);
        return new SerializedFile(this, `level${level}`, true);
    }

    follow(from: SerializedFile, ref: ObjectRef): FoundObject {
        return { file: ref.file === 0 ? from : this.file(from.fileName(ref)), id: ref.id };
    }

    /** The class a MonoBehaviour is, without its namespace; null for a missing script and for one of
     * the engine's own. */
    scriptName(file: SerializedFile, id: number): string | null {
        const ref = file.scriptOf(id);
        if (ref === null || file.fileName(ref).startsWith(ENGINES)) return null;
        const key = `${file.fileName(ref)}:${ref.id}`;
        const held = this.scriptNames.get(key);
        if (held !== undefined) return held;
        const script = this.follow(file, ref);
        const r = script.file.reader(script.id);
        r.string();
        r.skip(4 + HASH_BYTES);
        const name = r.string();
        this.scriptNames.set(key, name);
        return name;
    }

    /** The MonoBehaviours of a file whose class is in `wanted`. */
    scripts(
        file: SerializedFile,
        wanted: ReadonlySet<string>,
    ): Array<{ id: number; script: string }> {
        return file.idsOf(CLASS.monoBehaviour).flatMap(id => {
            const script = this.scriptName(file, id);
            return script !== null && wanted.has(script) ? [{ id, script }] : [];
        });
    }
}

/** A MonoBehaviour's own fields: past its header and its name. */
export function fieldsOf(file: SerializedFile, id: number): ByteReader {
    const r = file.reader(id);
    r.skip(BEHAVIOUR_HEADER_BYTES);
    r.string();
    return r;
}

/** A GameObject's components. */
export function componentsOf(r: ByteReader): ObjectRef[] {
    return Array.from({ length: r.i32() }, () => r.ref());
}
