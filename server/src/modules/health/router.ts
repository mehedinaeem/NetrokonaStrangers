import { Router } from 'express';
import { healthResponseSchema } from '@nazrul-stranger/shared';
export const healthRouter = Router();
healthRouter.get('/', (_req, res) => {
  res
    .set('Cache-Control', 'no-store')
    .json(
      healthResponseSchema.parse({ status: 'ok', service: 'nazrul-stranger' }),
    );
});
