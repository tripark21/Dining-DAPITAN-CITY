import { Router } from 'express';
import adminRoutes from './admin.routes';
import authRoutes from './auth.routes';
import deliveryAddressesRoutes from './deliveryAddresses.routes';
import menuRoutes from './menu.routes';
import notificationsRoutes from './notifications.routes';
import ordersRoutes from './orders.routes';
import paymentMethodsRoutes from './paymentMethods.routes';
import paymentsRoutes from './payments.routes';
import reservationsRoutes from './reservations.routes';
import restaurantsRoutes from './restaurants.routes';
import reviewsRoutes from './reviews.routes';
import systemRoutes from './system.routes';
import tablesRoutes from './tables.routes';
import verificationsRoutes from './verifications.routes';

const apiV1Router = Router();

apiV1Router.use('/', systemRoutes);
apiV1Router.use('/auth', authRoutes);
apiV1Router.use('/verifications', verificationsRoutes);
apiV1Router.use('/delivery-addresses', deliveryAddressesRoutes);

apiV1Router.use('/restaurants', restaurantsRoutes);
apiV1Router.use('/restaurants/:restaurantId/tables', tablesRoutes);
apiV1Router.use('/restaurants/:restaurantId/menu', menuRoutes);
apiV1Router.use('/restaurants/:restaurantId/payment-methods', paymentMethodsRoutes);

apiV1Router.use('/reservations', reservationsRoutes);
apiV1Router.use('/orders', ordersRoutes);
apiV1Router.use('/payments', paymentsRoutes);
apiV1Router.use('/reviews', reviewsRoutes);
apiV1Router.use('/notifications', notificationsRoutes);
apiV1Router.use('/admin', adminRoutes);

export default apiV1Router;
