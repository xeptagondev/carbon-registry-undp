import {
  CanActivate,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

// Gates the Safeguards (SES) module's own endpoints on `features.safeguardsEnabled`
// (SAFEGUARDS_ENABLED). A registry that does not run safeguards gets a 404, as if the routes
// were never mounted, rather than a 403 that would suggest a permission it could be granted.
//
// Deliberately not applied to document submission: the PDD / Validation / Monitoring /
// Verification paths already accept a payload without safeguards data, so they need no gate.
@Injectable()
export class SafeguardsEnabledGuard implements CanActivate {
  constructor(private readonly configService: ConfigService) {}

  canActivate(): boolean {
    // Default on, matching configuration.ts, if the key is somehow absent.
    const enabled = this.configService.get<boolean>(
      "features.safeguardsEnabled",
      true
    );
    if (enabled === false) {
      throw new NotFoundException("Safeguards module is not enabled");
    }
    return true;
  }
}
