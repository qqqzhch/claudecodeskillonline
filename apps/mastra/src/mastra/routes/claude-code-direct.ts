import { registerApiRoute } from '@mastra/core/server'
import { codeSupervisor } from '../agents/claude-code-agent'

// Safely extract text from any value
function extractText(val: any): string {
  if (val == null) return ''
  if (typeof val === 'string') return val
  if (typeof val.text === 'string') return val.text
  if (typeof val.output === 'string') return val.output
  if (typeof val.result === 'string') return val.result
  if (typeof val.delta === 'string') return val.delta
  try {
    return JSON.stringify(val)
  } catch {
    return String(val)
  }
}

// Extract a human-readable description from tool args
function extractToolDesc(args: any): string {
  if (args == null) return ''
  if (typeof args === 'string') {
    try {
      const parsed = JSON.parse(args)
      return parsed.command || parsed.path || parsed.file_path || parsed.query || parsed.pattern || ''
    } catch {
      return args.slice(0, 100)
    }
  }
  if (typeof args === 'object') {
    return args.command || args.path || args.file_path || args.query || args.pattern || ''
  }
  return ''
}

// Extract meaningful content from tool result
function extractToolResult(rawResult: any): string {
  if (rawResult == null) return ''
  if (typeof rawResult === 'string') return rawResult.slice(0, 500)
  if (typeof rawResult === 'object') {
    // ACP tool results often have { content: [{ type: "text", text: "..." }] }
    const content = rawResult.content
    if (Array.isArray(content)) {
      return content
        .map((c: any) => typeof c?.text === 'string' ? c.text : '')
        .join('')
        .slice(0, 500)
    }
  }
  return extractText(rawResult).slice(0, 500)
}

let toolCallCounter = 0

export const claudeCodeDirectRoute = registerApiRoute('/custom/claude-code', {
  method: 'POST',
  handler: async (c) => {
    try {
      const body = await c.req.json()
      const msgs = body.messages || []
      const coreMessages = msgs.map((m: any) => ({
        role: (m.role === 'user' || m.role === 'assistant') ? (m.role as 'user' | 'assistant') : 'user',
        content: typeof m.content === 'string' ? m.content : '',
      }))

      if (coreMessages.length === 0) {
        return c.json({ error: 'No messages' }, 400)
      }

      // Reset counter per request
      toolCallCounter = 0

      // 准备 stream options 让消息保存到 thread
      // AgentStreamOptions.memory 是 AgentMemoryOption 类型，thread 字段接收线程 ID
      const streamOptions: any = {}
      if (body.threadId) {
        streamOptions.memory = {
          thread: body.threadId,
          resource: body.resourceId || 'user-1',
        }
      }

      const result = await codeSupervisor.stream(coreMessages, streamOptions)
      console.log('[chat-route] stream started');

      const encoder = new TextEncoder()
      const responseStream = new ReadableStream<Uint8Array>({
        async start(controller) {
          try {
            console.log('[chat-route] 开始迭代 fullStream');
            for await (const chunk of result.fullStream) {
              console.log('[chat-route] chunk type:', chunk.type);
              const p = (chunk as any).payload || {}

              switch (chunk.type) {
                case 'text-delta': {
                  const text = extractText(p)
                  if (text) {
                    controller.enqueue(
                      encoder.encode(`data: ${JSON.stringify({ type: 'text-delta', text })}\n\n`)
                    )
                  }
                  break
                }

                case 'reasoning-delta': {
                  const text = extractText(p)
                  if (text) {
                    controller.enqueue(
                      encoder.encode(`data: ${JSON.stringify({ type: 'reasoning-delta', text })}\n\n`)
                    )
                  }
                  break
                }

                case 'tool-call': {
                  // Supervisor delegating to a sub-agent — forward as tool-call event
                  const toolName = p.toolName || 'unknown'
                  const toolCallId = p.toolCallId || `tc_${toolCallCounter++}`
                  const args = p.args || p.input || ''
                  const argsText = typeof args === 'string' ? args : JSON.stringify(args)
                  console.log(`[chat-route] tool-call: ${toolName}`)
                  controller.enqueue(
                    encoder.encode(`data: ${JSON.stringify({ type: 'tool-call', toolCallId, toolName, argsText })}\n\n`)
                  )
                  break
                }

                case 'tool-output': {
                  // ACP agent's real-time streaming output nested inside tool-output
                  const innerChunk = p.output || p
                  const innerType = innerChunk.type
                  const innerPayload = innerChunk.payload || {}
                  const innerText = extractText(innerPayload)

                  if (innerType === 'text-delta' && innerText) {
                    controller.enqueue(
                      encoder.encode(`data: ${JSON.stringify({ type: 'text-delta', text: innerText })}\n\n`)
                    )
                  } else if (innerType === 'reasoning-delta' && innerText) {
                    controller.enqueue(
                      encoder.encode(`data: ${JSON.stringify({ type: 'reasoning-delta', text: innerText })}\n\n`)
                    )
                  } else if (innerType === 'tool-call') {
                    // Claude Code calling a tool (Read, Write, Terminal, etc.)
                    const acpTool = innerPayload.toolName || 'tool'
                    const acpToolCallId = innerPayload.toolCallId || `acp_${toolCallCounter++}`
                    const desc = extractToolDesc(innerPayload.args || innerPayload.input)
                    const argsText = desc ? JSON.stringify({ description: desc }) : ''
                    console.log(`[chat-route] ACP tool-call: ${acpTool}: ${desc}`)
                    controller.enqueue(
                      encoder.encode(`data: ${JSON.stringify({ type: 'tool-call', toolCallId: acpToolCallId, toolName: acpTool, argsText })}\n\n`)
                    )
                  } else if (innerType === 'tool-result') {
                    // Claude Code tool result
                    const acpToolCallId = innerPayload.toolCallId || `acp_${toolCallCounter++}`
                    const summary = extractToolResult(innerPayload.result)
                    console.log(`[chat-route] ACP tool-result: ${summary.slice(0, 80)}`)
                    controller.enqueue(
                      encoder.encode(`data: ${JSON.stringify({ type: 'tool-result', toolCallId: acpToolCallId, result: summary })}\n\n`)
                    )
                  }
                  break
                }

                case 'tool-result': {
                  // Supervisor-level tool result — extract and forward
                  const toolCallId = p.toolCallId || ''
                  const result = extractToolResult(p.result)
                  if (toolCallId) {
                    controller.enqueue(
                      encoder.encode(`data: ${JSON.stringify({ type: 'tool-result', toolCallId, result })}\n\n`)
                    )
                  }
                  break
                }

                case 'finish': {
                  controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'finish' })}\n\n`))
                  break
                }
              }
            }
          } catch (streamError: any) {
            console.error('[chat-route] stream error:', streamError?.message || streamError)
            console.error('[chat-route] stream error stack:', streamError?.stack)
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ type: 'error', text: streamError?.message || 'Stream error' })}\n\n`)
            )
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'finish' })}\n\n`))
          } finally {
            controller.close()
          }
        },
      })

      return new Response(responseStream, {
        headers: {
          'Content-Type': 'text/event-stream',
          'Transfer-Encoding': 'chunked',
        },
      })
    } catch (error: any) {
      console.error('[chat-route] init error:', error?.message || error)
      console.error('[chat-route] init error stack:', error?.stack)
      return c.json({ error: error?.message || 'Internal Server Error' }, 500)
    }
  },
})
