import { Prisma } from '@prisma/client'
import { prisma } from './prisma'
import { Ticket, TicketCategory, TicketPriority, TicketStatus, TriageStatus } from '../domain/ticket'

export type TicketFilter = {
  customerId?: string
  status?: TicketStatus
}

export type TicketUpdate = Partial<Pick<Ticket, 'status' | 'assigneeId' | 'category' | 'priority' | 'triageStatus'>>

type TicketAuthor = { id: string; name: string; role: string }

type TicketReply = {
  id: string
  ticketId: string
  authorId: string
  body: string
  createdAt: Date
  author: TicketAuthor
}

type TicketAttachment = {
  id: string
  ticketId: string
  uploaderId: string
  originalName: string
  storedName: string
  mimeType: string
  sizeBytes: number
  createdAt: Date
}

type TicketDetails = Ticket & {
  replies: TicketReply[]
  attachments: TicketAttachment[]
}

export interface TicketRepository {
  create(data: { title: string; description: string; customerId: string }): Promise<Ticket>
  findById(id: string): Promise<Ticket | null>
  findByIdWithDetails(id: string): Promise<TicketDetails | null>
  list(filter: TicketFilter, page: number, pageSize: number): Promise<{ items: Ticket[]; total: number }>
  update(id: string, data: TicketUpdate): Promise<Ticket>
  listPendingTriage(limit: number): Promise<Ticket[]>
  markTriageDone(id: string, category: TicketCategory, priority: TicketPriority): Promise<Ticket>
  markTriageFailed(id: string): Promise<Ticket>
}

class PrismaTicketRepository implements TicketRepository {
  create(data: { title: string; description: string; customerId: string }) {
    return prisma.ticket.create({ data })
  }

  findById(id: string) {
    return prisma.ticket.findUnique({ where: { id } })
  }

  findByIdWithDetails(id: string) {
    return prisma.ticket.findUnique({
      where: { id },
      include: {
        replies: {
          orderBy: { createdAt: 'asc' },
          include: { author: { select: { id: true, name: true, role: true } } },
        },
        attachments: { orderBy: { createdAt: 'asc' } },
      },
    })
  }

  async list(filter: TicketFilter, page: number, pageSize: number) {
    const where: Prisma.TicketWhereInput = {}
    if (filter.customerId) where.customerId = filter.customerId
    if (filter.status) where.status = filter.status
    const [items, total] = await Promise.all([
      prisma.ticket.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.ticket.count({ where }),
    ])
    return { items, total }
  }

  update(id: string, data: TicketUpdate) {
    return prisma.ticket.update({ where: { id }, data })
  }

  listPendingTriage(limit: number) {
    return prisma.ticket.findMany({
      where: { triageStatus: 'pending' satisfies TriageStatus },
      orderBy: { createdAt: 'asc' },
      take: limit,
    })
  }

  markTriageDone(id: string, category: TicketCategory, priority: TicketPriority) {
    return prisma.ticket.update({
      where: { id },
      data: { category, priority, triageStatus: 'done' },
    })
  }

  markTriageFailed(id: string) {
    return prisma.ticket.update({
      where: { id },
      data: { triageStatus: 'failed' },
    })
  }
}

export const ticketRepository = new PrismaTicketRepository()
