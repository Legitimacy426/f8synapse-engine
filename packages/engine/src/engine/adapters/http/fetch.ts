import { logger } from '../../../utils/logger';

export interface IHttpAdapter {
  fetch(url: string, options: RequestInit): Promise<Response>;
}

export class FetchHttpAdapter implements IHttpAdapter {
  async fetch(url: string, options: RequestInit): Promise<Response> {
    logger.debug(`Making HTTP request to ${url}`, { options });
    return fetch(url, options);
  }
}
