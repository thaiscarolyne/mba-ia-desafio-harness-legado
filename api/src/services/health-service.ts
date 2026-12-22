import { HealthRepository } from '../repositories/health-repository'

export class HealthService {
  constructor(private health: HealthRepository) {}

  async check() {
    await this.health.ping()
    return { status: 'ok' as const, db: 'ok' as const }
  }
}
