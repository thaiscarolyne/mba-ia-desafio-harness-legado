import { createApp } from './http/app'
import { userRepository } from './repositories/user-repository'
import { ticketRepository } from './repositories/ticket-repository'
import { replyRepository } from './repositories/reply-repository'
import { attachmentRepository } from './repositories/attachment-repository'
import { healthRepository } from './repositories/health-repository'
import { statsRepository } from './repositories/stats-repository'
import { AuthService } from './services/auth-service'
import { TicketService } from './services/ticket-service'
import { AttachmentService } from './services/attachment-service'
import { HealthService } from './services/health-service'
import { StatsService } from './services/stats-service'

export function buildApp() {
  const authService = new AuthService(userRepository)
  const ticketService = new TicketService(ticketRepository, replyRepository)
  const attachmentService = new AttachmentService(attachmentRepository, ticketService)
  const healthService = new HealthService(healthRepository)
  const statsService = new StatsService(statsRepository)

  return createApp({
    authService,
    ticketService,
    attachmentService,
    healthService,
    statsService,
  })
}
