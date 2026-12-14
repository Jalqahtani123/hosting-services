import { describe, expect, it } from "vitest";
import { signStripePayload, verifyStripeSignature } from "@/lib/stripe-sig";
import { sniffImage } from "@/lib/image-sniff";

describe("Stripe webhook signatures", () => {
  const secret = "whsec_test_secret";
  const body = JSON.stringify({ type: "checkout.session.completed", data: { object: { id: "cs_1" } } });

  it("accepts a valid, fresh signature", () => {
    expect(verifyStripeSignature(body, signStripePayload(body, secret), secret)).toBe(true);
  });

  it("rejects tampered bodies, wrong secrets and replays outside the tolerance", () => {
    const header = signStripePayload(body, secret);
    expect(verifyStripeSignature(body + " ", header, secret)).toBe(false);
    expect(verifyStripeSignature(body, header, "whsec_other")).toBe(false);
    const old = signStripePayload(body, secret, Math.floor(Date.now() / 1000) - 3600);
    expect(verifyStripeSignature(body, old, secret)).toBe(false);
    expect(verifyStripeSignature(body, null, secret)).toBe(false);
    expect(verifyStripeSignature(body, "t=abc,v1=zz", secret)).toBe(false);
  });

  it("accepts any matching v1 when several are present (secret rotation)", () => {
    const good = signStripePayload(body, secret);
    const t = good.split(",")[0];
    expect(verifyStripeSignature(body, `${t},v1=${"0".repeat(64)},${good.split(",")[1]}`, secret)).toBe(true);
  });
});

describe("receipt image sniffing", () => {
  it("detects real image signatures only", () => {
    expect(sniffImage(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe("image/png");
    expect(sniffImage(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImage(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 "))).toBe("image/webp");
    expect(sniffImage(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(sniffImage(new TextEncoder().encode("%PDF-1.7"))).toBeNull();
  });
});

import { signV4, encodeS3Path, amzDate } from "@/lib/s3-sign";

describe("S3 SigV4", () => {
  it("matches the AWS documented GET-object example", () => {
    const r = signV4({
      method: "GET",
      host: "examplebucket.s3.amazonaws.com",
      path: "/test.txt",
      headers: { range: "bytes=0-9", "x-amz-content-sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", "x-amz-date": "20130524T000000Z" },
      payloadHash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      region: "us-east-1",
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    });
    expect(r.signature).toBe("f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41");
    expect(r.signedHeaders).toBe("host;range;x-amz-content-sha256;x-amz-date");
  });
  it("encodes keys and dates", () => {
    expect(encodeS3Path("mc/backups/a b(1).tar.gz")).toBe("mc/backups/a%20b%281%29.tar.gz");
    expect(amzDate(new Date("2026-12-14T08:09:10.123Z"))).toBe("20261214T080910Z");
  });
});
