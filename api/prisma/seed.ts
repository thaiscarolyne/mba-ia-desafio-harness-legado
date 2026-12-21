import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

const SEED_TICKETS = [
  {
    title: 'Não consigo emitir a segunda via do boleto',
    description: 'Quando clico em segunda via aparece uma tela em branco. Preciso pagar até sexta.',
    status: undefined as undefined,
    category: undefined as undefined,
    priority: undefined as undefined,
    triageStatus: undefined as undefined,
    assigneeEmail: undefined as string | undefined,
    replies: [] as Array<{ authorEmail: string; body: string }>,
  },
  {
    title: 'Erro ao salvar o perfil',
    description: 'Ao alterar o telefone no perfil aparece a mensagem "erro inesperado".',
    status: 'in_progress' as const,
    category: 'technical' as const,
    priority: 'medium' as const,
    triageStatus: 'done' as const,
    assigneeEmail: 'agente@balcao.dev',
    replies: [{ authorEmail: 'agente@balcao.dev', body: 'Oi, Carlos! Já estamos olhando o problema.' }],
  },
  {
    title: 'Dúvida sobre troca de senha',
    description: 'Qual o tamanho mínimo de senha que o sistema aceita?',
    status: 'resolved' as const,
    category: 'account' as const,
    priority: 'low' as const,
    triageStatus: 'done' as const,
    assigneeEmail: 'agente@balcao.dev',
    replies: [
      { authorEmail: 'agente@balcao.dev', body: 'A senha precisa ter pelo menos 8 caracteres.' },
      { authorEmail: 'cliente@balcao.dev', body: 'Obrigado!' },
    ],
  },
]

async function main() {
  const adminHash = await bcrypt.hash('Admin@123', 10)
  const agentHash = await bcrypt.hash('Agente@123', 10)
  const customerHash = await bcrypt.hash('Cliente@123', 10)

  const admin = await prisma.user.upsert({
    where: { email: 'admin@balcao.dev' },
    update: { name: 'Admin', passwordHash: adminHash, role: 'admin' },
    create: { name: 'Admin', email: 'admin@balcao.dev', passwordHash: adminHash, role: 'admin' },
  })

  const agent = await prisma.user.upsert({
    where: { email: 'agente@balcao.dev' },
    update: { name: 'Ana Atendente', passwordHash: agentHash, role: 'agent' },
    create: {
      name: 'Ana Atendente',
      email: 'agente@balcao.dev',
      passwordHash: agentHash,
      role: 'agent',
    },
  })

  const customer = await prisma.user.upsert({
    where: { email: 'cliente@balcao.dev' },
    update: { name: 'Carlos Cliente', passwordHash: customerHash, role: 'customer' },
    create: {
      name: 'Carlos Cliente',
      email: 'cliente@balcao.dev',
      passwordHash: customerHash,
      role: 'customer',
    },
  })

  const usersByEmail: Record<string, { id: string }> = {
    'admin@balcao.dev': admin,
    'agente@balcao.dev': agent,
    'cliente@balcao.dev': customer,
  }

  for (const seed of SEED_TICKETS) {
    const existing = await prisma.ticket.findFirst({ where: { title: seed.title } })
    if (existing) continue

    const assigneeId = seed.assigneeEmail ? usersByEmail[seed.assigneeEmail].id : undefined
    await prisma.ticket.create({
      data: {
        title: seed.title,
        description: seed.description,
        customerId: customer.id,
        ...(seed.status ? { status: seed.status } : {}),
        ...(seed.category ? { category: seed.category } : {}),
        ...(seed.priority ? { priority: seed.priority } : {}),
        ...(seed.triageStatus ? { triageStatus: seed.triageStatus } : {}),
        ...(assigneeId ? { assigneeId } : {}),
        replies: seed.replies.length
          ? {
              create: seed.replies.map((reply) => ({
                authorId: usersByEmail[reply.authorEmail].id,
                body: reply.body,
              })),
            }
          : undefined,
      },
    })
  }

  console.log(`seed ok: ${admin.email}, ${agent.email}, ${customer.email}`)
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
