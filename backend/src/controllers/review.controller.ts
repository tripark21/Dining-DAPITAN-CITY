import { Request, Response } from 'express';
import { ReviewModel } from '../models/review.model';
import { paginationSchema, parseBody, parseQuery, parseUuidParam } from '../utils/validation';
import {
  createFoodReviewSchema,
  createRestaurantReviewSchema,
} from '../validators/review.validator';
import { formatReview, formatReviewList } from '../views/review.view';

export const ReviewController = {
  async createRestaurantReview(req: Request, res: Response): Promise<void> {
    const body = parseBody(createRestaurantReviewSchema, req.body);
    const review = await ReviewModel.createRestaurantReview(req.user!.userId, body);
    res.status(201).json(formatReview(review));
  },

  async listRestaurantReviews(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const q = parseQuery(paginationSchema, req.query);
    const { averageRating, rows, total } = await ReviewModel.listRestaurantReviews(
      restaurantId,
      q.page,
      q.limit
    );
    res.json(formatReviewList(averageRating, rows, q.page, q.limit, total));
  },

  async createFoodReview(req: Request, res: Response): Promise<void> {
    const body = parseBody(createFoodReviewSchema, req.body);
    const review = await ReviewModel.createFoodReview(req.user!.userId, body);
    res.status(201).json(formatReview(review));
  },

  async listFoodReviews(req: Request, res: Response): Promise<void> {
    const menuItemId = parseUuidParam(req.params.menuItemId, 'menuItemId');
    const q = parseQuery(paginationSchema, req.query);
    const { averageRating, rows, total } = await ReviewModel.listFoodReviews(
      menuItemId,
      q.page,
      q.limit
    );
    res.json(formatReviewList(averageRating, rows, q.page, q.limit, total));
  },
};
