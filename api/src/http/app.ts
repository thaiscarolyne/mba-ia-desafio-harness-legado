import express from 'express'
import cors from 'cors'
import { env } from '../config/env'
import { AuthService } from '../services/auth-service'
import { TicketService } from '../services/ticket-service'
import { AttachmentService } from '../services/attachment-service'
import { HealthService } from '../services/health-service'
import { StatsService } from '../services/stats-service'
import { createHealthRoutes } from './routes/health'
import { createAuthRoutes } from './routes/auth'
import { createTicketRoutes } from './routes/tickets'
import { createAttachmentRoutes } from './routes/attachments'
import { createStatsRoutes } from './routes/stats'
import { errorHandler, notFoundHandler } from './errors'
import './types'

type AppServices = {
  authService: AuthService
  ticketService: TicketService
  attachmentService: AttachmentService
  healthService: HealthService
  statsService: StatsService
}

export function createApp(services: AppServices) {
  const app = express()

  app.use(cors({ origin: env.WEB_ORIGIN }))
  app.use(express.json())

  app.use('/api/health', createHealthRoutes(services.healthService))
  app.use('/api/auth', createAuthRoutes(services.authService))
  app.use(
    '/api/tickets',
    createTicketRoutes(services.ticketService, services.attachmentService, services.authService),
  )
  app.use('/api/attachments', createAttachmentRoutes(services.attachmentService))
  app.use('/api/stats', createStatsRoutes(services.statsService))

  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
