import { Request, Response } from 'express';
import { getPublicPolicies } from '../config/policies';
import { SystemModel } from '../models/system.model';
import { formatHealthResponse, formatPoliciesResponse } from '../views/system.view';

export const SystemController = {
  async getHealth(_req: Request, res: Response): Promise<void> {
    const schemaReady = await SystemModel.isSchemaReady();
    res.json(formatHealthResponse(schemaReady));
  },

  getPolicies(_req: Request, res: Response): void {
    res.json(formatPoliciesResponse(getPublicPolicies()));
  },
};
