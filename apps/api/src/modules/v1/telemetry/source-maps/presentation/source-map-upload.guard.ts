import { CanActivate, createParamDecorator, ExecutionContext, Injectable } from "@nestjs/common";
import { ApiKeyAuthenticator, type ValidatedApiKey } from "@soonwhy/shared";
import { requireApiKey } from "../../../../../common/auth/require-api-key";
import { SOURCEMAPS_WRITE_SCOPE } from "../domain/source-map.constants";

interface KeyedRequest {
  headers: Record<string, string | string[] | undefined>;
  sourceMapKey?: ValidatedApiKey;
}

@Injectable()
export class SourceMapUploadGuard implements CanActivate {
  constructor(private readonly apiKeys: ApiKeyAuthenticator) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<KeyedRequest>();
    const header = request.headers.authorization;
    request.sourceMapKey = await requireApiKey(this.apiKeys, Array.isArray(header) ? header[0] : header, {
      scope: SOURCEMAPS_WRITE_SCOPE,
    });
    return true;
  }
}

export const UploadKey = createParamDecorator((_data: unknown, context: ExecutionContext): ValidatedApiKey => {
  const key = context.switchToHttp().getRequest<KeyedRequest>().sourceMapKey;
  if (!key) throw new Error("source map upload guard did not run");
  return key;
});
