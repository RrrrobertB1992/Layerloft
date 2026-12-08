/** Types and constants shared by the Layerloft server and web UI. */

export const APP_NAME = 'Layerloft';

/** Response body of `GET /api/health`. */
export interface HealthResponse {
  status: 'ok';
  name: typeof APP_NAME;
}
