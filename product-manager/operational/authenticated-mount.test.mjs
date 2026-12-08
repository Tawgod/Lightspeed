// Run against a separate exact Web 086111b8 checkout. No network or actual PIN.
import {registerSharedAuthenticationTests} from './authenticated-mount.contract.mjs';
import {createSharedToolSession} from '../../.web-source/shared-web/tool-session-client.mjs';
registerSharedAuthenticationTests(createSharedToolSession);
