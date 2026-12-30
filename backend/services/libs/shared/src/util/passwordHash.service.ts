import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as bcrypt from "bcrypt";

@Injectable()
export class PasswordHashService {
  constructor(private configService: ConfigService) {}

  /** The value to store: a bcrypt hash when ENCODE_PASSWORD=true, else as given. */
  getPasswordHash(password) {
    if (!this.isEncoded()) {
      return password;
    }
    return bcrypt.hashSync(password, this.saltRounds());
  }

  /**
   * Checks a password against the stored value. Never compare two hashes:
   * bcrypt salts each hash randomly, so hashing the same password twice gives
   * different strings.
   */
  async verify(password: string, stored?: string | null): Promise<boolean> {
    if (!password || !stored) {
      return false;
    }
    if (!this.isEncoded()) {
      return password === stored;
    }
    return stored.startsWith("$2") && bcrypt.compare(password, stored);
  }

  private isEncoded(): boolean {
    return String(this.configService.get("jwt.encodePassword")) === "true";
  }

  // SALT_ROUNDS arrives as a string, and bcrypt reads a string as a salt.
  private saltRounds(): number {
    const rounds = Number(this.configService.get("jwt.saltRounds"));
    return Number.isInteger(rounds) && rounds >= 4 && rounds <= 31 ? rounds : 10;
  }
}
