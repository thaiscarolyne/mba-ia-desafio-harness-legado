import { Router } from 'express'
import { StatsService } from '../../services/stats-service'
import { requireAuth, requireRole } from '../middlewares/auth'

export function createStatsRoutes(statsService: StatsService) {
  const router = Router()

  router.get('/', requireAuth, requireRole('admin'), async (_req, res, next) => {
    try {
      const overview = await statsService.getOverview()
      res.json(overview)
    } catch (err) {
      next(err)
    }
  })

  return router
}
