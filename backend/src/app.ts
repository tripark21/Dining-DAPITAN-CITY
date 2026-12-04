import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env';
import { getPublicPolicies } from './config/policies';
import { query } from './db/pool';
import { errorHandler, notFoundHandler } from './middleware/error.middleware';
import adminRoutes from './routes/admin.routes';
import authRoutes from './routes/auth.routes';
import deliveryAddressesRoutes from './routes/deliveryAddresses.routes';
import menuRoutes from './routes/menu.routes';
import notificationsRoutes from './routes/notifications.routes';
import ordersRoutes from './routes/orders.routes';
import paymentMethodsRoutes from './routes/paymentMethods.routes';
import paymentsRoutes from './routes/payments.routes';
import reservationsRoutes from './routes/reservations.routes';
import restaurantsRoutes from './routes/restaurants.routes';
import reviewsRoutes from './routes/reviews.routes';
import tablesRoutes from './routes/tables.routes';
import verificationsRoutes from './routes/verifications.routes';
import { asyncHandler } from './utils/asyncHandler';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(
    cors({
      origin: env.corsOrigin === '*' ? true : env.corsOrigin.split(',').map((o) => o.trim()),
      credentials: true,
    })
  );

  if (env.nodeEnv !== 'test') {
    app.use(morgan('combined'));
    app.use(
      '/api/v1/auth',
      rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 100,
        standardHeaders: true,
        legacyHeaders: false,
      })
    );
  }

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  app.get(
    '/api/v1/health',
    asyncHandler(async (_req, res) => {
      const dbRes = await query<{ schema_exists: boolean }>(
        `SELECT EXISTS(
           SELECT 1 FROM information_schema.schemata WHERE schema_name = 'dapitan_dine'
         ) AS schema_exists`
      );
      res.json({
        status: 'ok',
        service: 'dapitan-dine-backend',
        database: 'connected',
        schema_ready: Boolean(dbRes.rows[0]?.schema_exists),
        timestamp: new Date().toISOString(),
      });
    })
  );

  app.get('/api/v1/policies', (_req, res) => {
    res.json({ policies: getPublicPolicies() });
  });

  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/verifications', verificationsRoutes);
  app.use('/api/v1/delivery-addresses', deliveryAddressesRoutes);

  app.use('/api/v1/restaurants', restaurantsRoutes);
  app.use('/api/v1/restaurants/:restaurantId/tables', tablesRoutes);
  app.use('/api/v1/restaurants/:restaurantId/menu', menuRoutes);
  app.use('/api/v1/restaurants/:restaurantId/payment-methods', paymentMethodsRoutes);

  app.use('/api/v1/reservations', reservationsRoutes);
  app.use('/api/v1/orders', ordersRoutes);
  app.use('/api/v1/payments', paymentsRoutes);
  app.use('/api/v1/reviews', reviewsRoutes);
  app.use('/api/v1/notifications', notificationsRoutes);
  app.use('/api/v1/admin', adminRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
