import { Injectable, UnauthorizedException } from "@nestjs/common";
import { PassportStrategy } from "@nestjs/passport";
import { HeaderAPIKeyStrategy } from "passport-headerapikey";
import { AuthService } from "../auth.service";

@Injectable()
export class ApiKeyStrategy extends PassportStrategy(HeaderAPIKeyStrategy, "api-key") {
  constructor(private authService: AuthService) {
    const headerKeyApiKey = "api_key";

    super({ header: headerKeyApiKey, prefix: "" }, true, async (apiKey, done) => {
      try {
        // validateApiKey is async: without the await the Promise itself is
        // truthy and every key would authenticate.
        const user = await this.authService.validateApiKey(apiKey);
        if (user) {
          return done(null, user);
        }
      } catch (e) {
        // fall through to unauthorized
      }
      return done(new UnauthorizedException(), null);
    });
  }
}
