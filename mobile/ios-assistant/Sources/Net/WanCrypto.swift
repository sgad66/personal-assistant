import CryptoKit
import Foundation
import Security

public struct WanEnvelope: Codable, Equatable {
    public let v: Int
    public let id: String
    public let n: String
    public let c: String
    public let m: String

    public init(v: Int, id: String, n: String, c: String, m: String) {
        self.v = v
        self.id = id
        self.n = n
        self.c = c
        self.m = m
    }
}

public struct WanKeys: Equatable {
    public let code: String
    public let topic: String
    public let encKey: Data
    public let macKey: Data
}

public enum WanCrypto {
    public static func normalizeWanPairCode(_ raw: String) -> String {
        raw.replacingOccurrences(of: "[\\s-]+", with: "", options: .regularExpression).uppercased()
    }

    public static func isValidWanPairCode(_ raw: String) -> Bool {
        let norm = normalizeWanPairCode(raw)
        return norm.range(of: "^[A-Z0-9]{6,32}$", options: .regularExpression) != nil
    }

    public static func parsePairingInput(_ raw: String) -> String? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        if trimmed.lowercased().hasPrefix("pa-sync://") {
            guard let comps = URLComponents(string: trimmed),
                  let val = comps.queryItems?.first(where: { $0.name == "c" })?.value else {
                return nil
            }
            let norm = normalizeWanPairCode(val)
            return isValidWanPairCode(norm) ? norm : nil
        }
        let norm = normalizeWanPairCode(trimmed)
        return isValidWanPairCode(norm) ? norm : nil
    }

    public static func deriveWanKeys(_ rawPairCode: String) -> WanKeys? {
        guard isValidWanPairCode(rawPairCode) else { return nil }
        let code = normalizeWanPairCode(rawPairCode)
        let topicDigest = sha256(Data("pa-wan-v1-topic:\(code)".utf8))
        let topicHex = String(toHexLower(topicDigest).prefix(24))
        return WanKeys(
            code: code,
            topic: "pa_wan_v1_\(topicHex)",
            encKey: sha256(Data("pa-wan-v1-enc:\(code)".utf8)),
            macKey: sha256(Data("pa-wan-v1-mac:\(code)".utf8))
        )
    }

    public static func encryptEnvelope(
        plaintextJson: String,
        keys: WanKeys,
        msgId: String = UUID().uuidString,
        fixedNonce: Data? = nil
    ) -> WanEnvelope {
        let nonce: Data
        if let fixedNonce, fixedNonce.count == 12 {
            nonce = fixedNonce
        } else {
            var bytes = [UInt8](repeating: 0, count: 12)
            _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
            nonce = Data(bytes)
        }
        let pt = Data(plaintextJson.utf8)
        let ct = ctrTransform(encKey: keys.encKey, nonce: nonce, input: pt)
        var macInput = Data(capacity: nonce.count + ct.count)
        macInput.append(nonce)
        macInput.append(ct)
        let macHex = toHexLower(hmacSha256(key: keys.macKey, input: macInput))
        return WanEnvelope(
            v: 1,
            id: msgId,
            n: toHexLower(nonce),
            c: ct.base64EncodedString(),
            m: macHex
        )
    }

    public static func encodeEnvelopeJson(_ envelope: WanEnvelope) -> String? {
        guard let data = try? JSONEncoder().encode(envelope) else { return nil }
        return String(data: data, encoding: .utf8)
    }

    public static func decryptEnvelope(_ rawJson: String, keys: WanKeys) -> (WanEnvelope, String)? {
        guard let data = rawJson.data(using: .utf8),
              let env = try? JSONDecoder().decode(WanEnvelope.self, from: data),
              env.v == 1, !env.id.isEmpty,
              env.n.range(of: "^[0-9a-f]{24}$", options: .regularExpression) != nil,
              env.m.range(of: "^[0-9a-f]{64}$", options: .regularExpression) != nil,
              let nonce = fromHex(env.n),
              let ct = Data(base64Encoded: env.c),
              let actualMac = fromHex(env.m) else {
            return nil
        }
        var macInput = Data(capacity: nonce.count + ct.count)
        macInput.append(nonce)
        macInput.append(ct)
        let expectedMac = hmacSha256(key: keys.macKey, input: macInput)
        guard constantTimeEqual(expectedMac, actualMac) else { return nil }
        let pt = ctrTransform(encKey: keys.encKey, nonce: nonce, input: ct)
        guard let text = String(data: pt, encoding: .utf8) else { return nil }
        return (env, text)
    }

    private static func ctrTransform(encKey: Data, nonce: Data, input: Data) -> Data {
        var out = Data(count: input.count)
        var macInput = Data(count: nonce.count + 4)
        macInput.replaceSubrange(0..<nonce.count, with: nonce)

        var offset = 0
        var counter: UInt32 = 0
        while offset < input.count {
            var be = counter.bigEndian
            withUnsafeBytes(of: &be) { bytes in
                macInput.replaceSubrange(nonce.count..<(nonce.count + 4), with: bytes)
            }
            let keystream = hmacSha256(key: encKey, input: macInput)
            let chunkLen = min(32, input.count - offset)
            for i in 0..<chunkLen {
                out[offset + i] = input[offset + i] ^ keystream[i]
            }
            offset += chunkLen
            counter &+= 1
        }
        return out
    }

    private static func sha256(_ data: Data) -> Data {
        Data(SHA256.hash(data: data))
    }

    private static func hmacSha256(key: Data, input: Data) -> Data {
        let sym = SymmetricKey(data: key)
        let auth = HMAC<SHA256>.authenticationCode(for: input, using: sym)
        return Data(auth)
    }

    private static func constantTimeEqual(_ a: Data, _ b: Data) -> Bool {
        guard a.count == b.count else { return false }
        var diff: UInt8 = 0
        for i in 0..<a.count { diff |= a[i] ^ b[i] }
        return diff == 0
    }

    public static func toHexLower(_ data: Data) -> String {
        let digits = Array("0123456789abcdef".utf8)
        var out: [UInt8] = []
        out.reserveCapacity(data.count * 2)
        for byte in data {
            out.append(digits[Int(byte >> 4)])
            out.append(digits[Int(byte & 0x0F)])
        }
        return String(decoding: out, as: UTF8.self)
    }

    public static func fromHex(_ hex: String) -> Data? {
        guard hex.count % 2 == 0 else { return nil }
        var out = Data(capacity: hex.count / 2)
        var idx = hex.startIndex
        while idx < hex.endIndex {
            let next = hex.index(idx, offsetBy: 2)
            guard let byte = UInt8(hex[idx..<next], radix: 16) else { return nil }
            out.append(byte)
            idx = next
        }
        return out
    }
}
