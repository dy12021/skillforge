import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import { mkdir, readFile, writeFile, lstat } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { AppError } from "./errors";
async function masterKey() {
  if (process.env.SKILLFORGE_MASTER_KEY) {
    const value = Buffer.from(process.env.SKILLFORGE_MASTER_KEY, "base64");
    if (value.length !== 32)
      throw new AppError(
        503,
        "VAULT_KEY_INVALID",
        "SKILLFORGE_MASTER_KEY 必须为32字节随机值的base64编码",
      );
    return value;
  }
  const workspace = resolve(
    process.cwd(),
    process.cwd().endsWith(sep + "web") ? "../.." : ".",
  );
  const directory = resolve(workspace, ".local"),
    path = resolve(directory, "model-secret.key");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  if ((await lstat(directory)).isSymbolicLink())
    throw new AppError(503, "UNSAFE_VAULT", "密钥目录不得为符号链接");
  try {
    await writeFile(path, randomBytes(32), { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  if ((await lstat(path)).isSymbolicLink())
    throw new AppError(503, "UNSAFE_VAULT", "密钥文件不得为符号链接");
  const value = await readFile(path);
  if (value.length !== 32)
    throw new AppError(
      503,
      "VAULT_KEY_INVALID",
      "本地主密钥已损坏，请从备份恢复",
    );
  return value;
}
export async function encryptSecret(value: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", await masterKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  return [iv, cipher.getAuthTag(), encrypted]
    .map((v) => v.toString("base64"))
    .join(".");
}
export async function decryptSecret(value: string | null) {
  if (!value) return "";
  try {
    const [iv, tag, encrypted] = value
      .split(".")
      .map((v) => Buffer.from(v, "base64"));
    const cipher = createDecipheriv("aes-256-gcm", await masterKey(), iv);
    cipher.setAuthTag(tag);
    return Buffer.concat([cipher.update(encrypted), cipher.final()]).toString(
      "utf8",
    );
  } catch {
    throw new AppError(
      503,
      "VAULT_UNAVAILABLE",
      "无法解密模型凭据，请检查主密钥或重新设置连接密钥",
    );
  }
}
