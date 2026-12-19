import java.io.File;
import java.security.*;
import java.security.cert.X509Certificate;
import java.time.Instant;
import java.util.*;

/** Read-only certificate audit. Passwords are received only in child-process environment. */
public final class VerifySigningKey {
    private static String quote(String value) {
        if (value == null) return "null";
        StringBuilder result = new StringBuilder("\"");
        for (char c : value.toCharArray()) {
            switch (c) {
                case '\\': result.append("\\\\"); break;
                case '"': result.append("\\\""); break;
                case '\n': result.append("\\n"); break;
                case '\r': result.append("\\r"); break;
                case '\t': result.append("\\t"); break;
                default:
                    if (c < 32) result.append(String.format("\\u%04x", (int)c));
                    else result.append(c);
            }
        }
        return result.append('"').toString();
    }
    private static String digest(String algorithm, byte[] value) throws Exception {
        return HexFormat.of().formatHex(MessageDigest.getInstance(algorithm).digest(value));
    }
    private static String signatureAlgorithm(PrivateKey key) {
        switch (key.getAlgorithm().toUpperCase(Locale.ROOT)) {
            case "RSA": return "SHA256withRSA";
            case "EC": return "SHA256withECDSA";
            case "DSA": return "SHA256withDSA";
            case "ED25519": return "Ed25519";
            default: return null;
        }
    }
    public static void main(String[] args) {
        char[] storePassword = Optional.ofNullable(System.getenv("CERT_AUDIT_STORE_PASSWORD")).orElse("").toCharArray();
        char[] keyPassword = Optional.ofNullable(System.getenv("CERT_AUDIT_KEY_PASSWORD")).orElse("").toCharArray();
        int exitCode = 0;
        try {
            if (args.length != 1 || storePassword.length == 0 || keyPassword.length == 0) {
                System.out.println("{\"status\":\"missing-local-input\"}");
                return;
            }
            KeyStore store = KeyStore.getInstance(new File(args[0]), storePassword);
            List<String> entries = new ArrayList<>();
            Enumeration<String> aliases = store.aliases();
            while (aliases.hasMoreElements()) {
                String alias = aliases.nextElement();
                java.security.cert.Certificate certificate = store.getCertificate(alias);
                if (!(certificate instanceof X509Certificate)) continue;
                X509Certificate x509 = (X509Certificate)certificate;
                boolean privateEntry = store.entryInstanceOf(alias, KeyStore.PrivateKeyEntry.class);
                boolean proof = false;
                String keyStatus = privateEntry ? "not-verified" : "certificate-only";
                if (privateEntry) {
                    try {
                        Key key = store.getKey(alias, keyPassword);
                        if (key instanceof PrivateKey) {
                            String algorithm = signatureAlgorithm((PrivateKey)key);
                            if (algorithm != null) {
                                byte[] challenge = new byte[32];
                                new SecureRandom().nextBytes(challenge);
                                Signature signer = Signature.getInstance(algorithm);
                                signer.initSign((PrivateKey)key);
                                signer.update(challenge);
                                byte[] signature = signer.sign();
                                Signature verifier = Signature.getInstance(algorithm);
                                verifier.initVerify(x509.getPublicKey());
                                verifier.update(challenge);
                                proof = verifier.verify(signature);
                                Arrays.fill(challenge, (byte)0);
                                Arrays.fill(signature, (byte)0);
                                keyStatus = proof ? "verified-in-memory" : "public-key-mismatch";
                            } else keyStatus = "unsupported-proof-algorithm";
                        }
                    } catch (Exception ignored) {
                        keyStatus = "key-password-or-provider-failed";
                    }
                }
                byte[] encoded = x509.getEncoded();
                entries.add("{\"alias\":" + quote(alias)
                    + ",\"validFrom\":" + quote(x509.getNotBefore().toInstant().toString())
                    + ",\"validUntil\":" + quote(x509.getNotAfter().toInstant().toString())
                    + ",\"sha1\":" + quote(digest("SHA-1", encoded))
                    + ",\"sha256\":" + quote(digest("SHA-256", encoded))
                    + ",\"privateKeyEntry\":" + privateEntry
                    + ",\"privateKeyVerified\":" + proof
                    + ",\"keyStatus\":" + quote(keyStatus) + "}");
            }
            System.out.println("{\"status\":\"inspected\",\"storeType\":" + quote(store.getType())
                + ",\"checkedAt\":" + quote(Instant.now().toString())
                + ",\"entries\":[" + String.join(",", entries) + "]}");
        } catch (Exception ignored) {
            // Never emit exception messages, environment values, or private-key material.
            System.out.println("{\"status\":\"store-password-or-format-failed\"}");
            exitCode = 3;
        } finally {
            Arrays.fill(storePassword, '\0');
            Arrays.fill(keyPassword, '\0');
        }
        if (exitCode != 0) System.exit(exitCode);
    }
}
