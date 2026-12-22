import { Router } from 'express'
import multer from 'multer'
import { asyncHandler, HttpError } from '../errors'
import { requireAuth } from '../middlewares/auth'
import { TicketService } from '../../services/ticket-service'
import { AttachmentService } from '../../services/attachment-service'
import { AuthService } from '../../services/auth-service'
import { suggestReply } from '../../integrations/ai-client'

type TicketJsonSource = {
  id: string
  title: string
  description: string
  status: string
  category: string | null
  priority: string | null
  triageStatus: string
  customerId: string
  assigneeId: string | null
  createdAt: Date
  updatedAt: Date
}

type ReplyJsonSource = {
  id: string
  ticketId: string
  authorId: string
  body: string
  createdAt: Date
  author: { id: string; name: string; role: string }
}

function toTicketJson(t: TicketJsonSource) {
  return {
    id: t.id,
    title: t.title,
    description: t.description,
    status: t.status,
    category: t.category,
    priority: t.priority,
    triageStatus: t.triageStatus,
    customerId: t.customerId,
    assigneeId: t.assigneeId,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  }
}

function toReplyJson(r: ReplyJsonSource) {
  return {
    id: r.id,
    ticketId: r.ticketId,
    authorId: r.authorId,
    body: r.body,
    createdAt: r.createdAt.toISOString(),
    author: r.author,
  }
}

export function createTicketRoutes(
  ticketService: TicketService,
  attachmentService: AttachmentService,
  authService: AuthService,
) {
  const router = Router()
  const upload = multer({ storage: multer.memoryStorage() })

  router.use(requireAuth)

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const status = typeof req.query.status === 'string' ? req.query.status : undefined
      const page = typeof req.query.page === 'string' ? req.query.page : undefined
      const result = await ticketService.list(req.user, { status, page })
      res.json({ ...result, items: result.items.map(toTicketJson) })
    }),
  )

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const ticket = await ticketService.create(req.user, req.body)
      res.status(201).json(toTicketJson(ticket))
    }),
  )

  router.get(
    '/:id',
    asyncHandler(async (req, res) => {
      const ticket = await ticketService.getDetails(req.user, req.params.id)
      if (!ticket) throw new HttpError(404, 'not_found', 'Chamado não encontrado')
      res.json({
        ...toTicketJson(ticket),
        replies: ticket.replies.map(toReplyJson),
        attachments: ticket.attachments,
      })
    }),
  )

  router.post(
    '/:id/assign',
    asyncHandler(async (req, res) => {
      const ticket = await ticketService.assign(req.user, req.params.id)
      res.json(toTicketJson(ticket))
    }),
  )

  router.post(
    '/:id/resolve',
    asyncHandler(async (req, res) => {
      const ticket = await ticketService.resolve(req.user, req.params.id)
      res.json(toTicketJson(ticket))
    }),
  )

  router.post(
    '/:id/replies',
    asyncHandler(async (req, res) => {
      const reply = await ticketService.addReply(req.user, req.params.id, req.body)
      res.status(201).json(toReplyJson(reply))
    }),
  )

  router.post(
    '/:id/attachments',
    upload.single('file'),
    asyncHandler(async (req, res) => {
      const file = req.file
        ? {
            buffer: req.file.buffer,
            size: req.file.size,
            mimetype: req.file.mimetype,
            originalname: req.file.originalname,
          }
        : undefined
      const attachment = await attachmentService.upload(req.user, req.params.id, file)
      res.status(201).json(attachment)
    }),
  )

  router.post(
    '/:id/suggest-reply',
    asyncHandler(async (req, res) => {
      if (req.user.role === 'customer') {
        throw new HttpError(403, 'forbidden', 'Só atendentes e admins podem pedir sugestão')
      }
      const ticket = await ticketService.getById(req.user, req.params.id)
      const customer = await authService.findPublicById(ticket.customerId)
      const customerName = customer ? customer.name : 'cliente'
      const suggestion = await suggestReply({
        customerName,
        title: ticket.title,
        description: ticket.description,
      })
      res.json({ suggestion })
    }),
  )

  return router
}
