import { describe, expect, it } from "vitest";
import { randomSerialNumber } from "./authority";

// Générateur simulé : premier octet imposé, le reste à 0xab.
function fixedFirstByte(first: number) {
  return (bytes: Uint8Array<ArrayBuffer>) => {
    bytes.fill(0xab);
    bytes[0] = first;
    return bytes;
  };
}

describe("randomSerialNumber (#146)", () => {
  it.each([0x00, 0x7f, 0x80, 0xfe, 0xff])(
    "premier octet tiré 0x%s : 32 caractères hexadécimaux, ni zéro de tête ni bit de signe",
    (first) => {
      const serial = randomSerialNumber(fixedFirstByte(first));
      expect(serial).toMatch(/^[0-9a-f]{32}$/);
      const head = parseInt(serial.slice(0, 2), 16);
      expect(head).toBeGreaterThanOrEqual(0x01);
      expect(head).toBeLessThanOrEqual(0x7f);
    },
  );

  it("garde les 15 octets suivants tels qu'ils sont tirés", () => {
    expect(randomSerialNumber(fixedFirstByte(0x00)).slice(2)).toBe("ab".repeat(15));
  });

  it("tire des numéros différents avec le générateur réel", () => {
    expect(randomSerialNumber()).not.toBe(randomSerialNumber());
  });
});
