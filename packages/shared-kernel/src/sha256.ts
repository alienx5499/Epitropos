import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";

// Pure JS SHA-256 so the domain can hash without touching node or the platform.
// 0x-prefixed lowercase hex of the SHA-256 of the UTF-8 text.
export const sha256Hex = (text: string): string => `0x${bytesToHex(sha256(utf8ToBytes(text)))}`;
