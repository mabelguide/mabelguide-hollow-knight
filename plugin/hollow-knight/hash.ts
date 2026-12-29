/* FNV-1a: the same number for a text in the map's builder and in the running plugin */
const BASIS = 0x811c9dc5;
const PRIME = 0x01000193;

export function hashOf(text: string): number {
    let hash = BASIS;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, PRIME) >>> 0;
    }
    /* its low bits alone would follow the last letter */
    return (hash ^ (hash >>> 15)) >>> 0;
}

/** A room as the page knows it: its own name says what is in it. */
export const roomKey = (scene: string): string => `r${hashOf(scene).toString(36)}`;
