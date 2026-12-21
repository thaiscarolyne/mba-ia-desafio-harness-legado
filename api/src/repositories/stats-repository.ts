import { prisma } from './prisma'

export interface StatsRepository {
  aggregateTickets(): Promise<{
    statusRows: Array<{ status: string; count: number }>
    categoryRows: Array<{ category: string | null; count: number }>
    priorityRows: Array<{ priority: string | null; count: number }>
  }>
}

class PrismaStatsRepository implements StatsRepository {
  async aggregateTickets() {
    const [statusRows, categoryRows, priorityRows] = await Promise.all([
      prisma.ticket.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.ticket.groupBy({ by: ['category'], _count: { _all: true } }),
      prisma.ticket.groupBy({ by: ['priority'], _count: { _all: true } }),
    ])

    return {
      statusRows: statusRows.map((row) => ({ status: row.status, count: row._count._all })),
      categoryRows: categoryRows.map((row) => ({ category: row.category, count: row._count._all })),
      priorityRows: priorityRows.map((row) => ({ priority: row.priority, count: row._count._all })),
    }
  }
}

export const statsRepository = new PrismaStatsRepository()
