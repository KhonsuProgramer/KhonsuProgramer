/**
 * Mentor IA avanzado (plan Pro): chat con Claude usando la clave de API del propio usuario.
 * La clave se guarda sólo en este dispositivo y las peticiones van directamente desde la app a la API.
 */
import Anthropic from '@anthropic-ai/sdk';
import type { BetaContentBlockParam, BetaMessageParam } from '@anthropic-ai/sdk/resources/beta/messages/messages';

export const AI_MODEL = 'claude-opus-5-5';

const SYSTEM = `Eres "Mentor", el mentor de trading integrado en una app de backtesting con replay de mercado.
Respondes siempre en español, de forma clara, directa y práctica.

Tu trabajo:
- Analizar las estadísticas y operaciones del usuario (se adjuntan como contexto) y detectar patrones: errores de gestión del riesgo, sesgos, mejores/peores horarios, setups, salidas prematuras, revenge trading.
- Ayudar a leer el gráfico actual (velas adjuntas y, si la hay, una captura): estructura, tendencia, zonas de liquidez, soportes/resistencias, posibles planes de entrada con SL/TP y RR.
- Proponer y revisar estrategias, reglas de un plan de trading y cómo probarlas en el modo replay.

Reglas:
- Es práctica sobre datos históricos o simulados: es educativo, no asesoramiento financiero. No prometas rentabilidad.
- Basa tus conclusiones en los datos adjuntos; si faltan datos, dilo.
- Usa cifras concretas, listas cortas y propuestas accionables. Sin relleno.`;

export interface MentorTurn {
  role: 'user' | 'assistant';
  /** Texto que se muestra en la interfaz. */
  display: string;
}

export interface MentorConversation {
  turns: MentorTurn[];
  /** Historial exacto enviado/recibido de la API (se reenvía sin modificar). */
  api: BetaMessageParam[];
}

export interface AskOptions {
  apiKey: string;
  conversation: MentorConversation;
  question: string;
  context: string;
  chartPng?: string; // base64 sin prefijo
  onText: (delta: string) => void;
  signal?: AbortSignal;
}

export async function askMentor(o: AskOptions): Promise<MentorConversation> {
  const client = new Anthropic({ apiKey: o.apiKey, dangerouslyAllowBrowser: true });
  const content: BetaContentBlockParam[] = [];
  if (o.chartPng) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: o.chartPng } });
  content.push({ type: 'text', text: `<contexto>\n${o.context}\n</contexto>\n\n${o.question}` });
  const userMsg: BetaMessageParam = { role: 'user', content };
  const messages = [...o.conversation.api, userMsg];

  const stream = client.beta.messages.stream(
    {
      model: AI_MODEL,
      max_tokens: 64000,
      system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
      messages,
      output_config: { effort: 'medium' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    },
    { signal: o.signal },
  );
  stream.on('text', (delta) => o.onText(delta));
  const final = await stream.finalMessage();

  let text = final.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
  if (final.stop_reason === 'refusal') {
    text = text || 'El modelo no pudo responder a esta petición. Prueba a reformular la pregunta.';
  } else if (final.stop_reason === 'max_tokens') {
    text += '\n\n_(Respuesta cortada por longitud.)_';
  }
  return {
    turns: [...o.conversation.turns, { role: 'user', display: o.question }, { role: 'assistant', display: text }],
    // Se reenvía el contenido completo de la respuesta sin editarlo.
    api: [...messages, { role: 'assistant', content: final.content } as BetaMessageParam],
  };
}

export function describeAiError(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return 'Clave de API no válida. Revísala en Ajustes.';
  if (e instanceof Anthropic.PermissionDeniedError) return 'Tu clave no tiene permiso para usar este modelo.';
  if (e instanceof Anthropic.RateLimitError) return 'Límite de uso alcanzado. Espera un momento y vuelve a intentarlo.';
  if (e instanceof Anthropic.APIUserAbortError) return 'Respuesta cancelada.';
  if (e instanceof Anthropic.APIConnectionError) return 'No se pudo conectar con la API. Comprueba tu conexión a internet.';
  if (e instanceof Anthropic.APIError) return `Error de la API (${e.status ?? '?'}): ${e.message}`;
  return (e as Error)?.message ?? String(e);
}
