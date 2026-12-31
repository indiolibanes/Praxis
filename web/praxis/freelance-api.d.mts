import type { AccessContext } from '../../src/access-types';
export function freelanceApi(request: Request, env: AccessContext['env'], identity: NonNullable<AccessContext['data']['share']>, path: string): Promise<Response>;
