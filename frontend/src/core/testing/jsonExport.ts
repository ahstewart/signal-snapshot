/**
 * Test-only helper: build SYNTHETIC Signal "Export chat history" main.jsonl content
 * (proto3-JSON frames as documented in docs/signal-export-format.md). Never import from app code.
 */
export const uuidToB64 = (uuid: string) => Buffer.from(uuid.replace(/-/g, ''), 'hex').toString('base64');

type Frame = Record<string, unknown>;

export interface ExportPerson {
  recipientId: string;
  aci: string;
}

export class JsonExportBuilder {
  private frames: Frame[];
  private items: Frame[] = [];
  private nextId = 1;
  readonly self: ExportPerson;

  /** `owner`: the account's own profile name (`account` frame); null = an export without one. */
  constructor(selfAci: string, owner: { given: string; family?: string } | null = { given: 'Robin', family: 'Park' }) {
    const account = owner ? { givenName: owner.given, ...(owner.family ? { familyName: owner.family } : {}) } : {};
    this.frames = [{ version: '1', backupTimeMs: String(Date.UTC(2026, 11, 20)) }, { account }];
    const id = String(this.nextId++);
    this.frames.push({ recipient: { id, self: {} } });
    this.self = { recipientId: id, aci: selfAci };
  }

  contact(aci: string | null, given: string, family?: string, opts: { system?: string } = {}): ExportPerson {
    const id = String(this.nextId++);
    this.frames.push({
      recipient: {
        id,
        contact: {
          ...(aci ? { aci: uuidToB64(aci) } : {}),
          profileGivenName: given,
          ...(family ? { profileFamilyName: family } : {}),
          ...(opts.system ? { systemGivenName: opts.system } : {}),
          e164: '15550000000',
          registered: {},
        },
      },
    });
    return { recipientId: id, aci: aci ?? '' };
  }

  /** Returns the chat id. */
  group(title: string, members: ExportPerson[]): string {
    const rid = String(this.nextId++);
    this.frames.push({
      recipient: {
        id: rid,
        group: { snapshot: { title: { title }, members: members.map((m) => ({ userId: uuidToB64(m.aci), role: 'DEFAULT' })) } },
      },
    });
    return this.chat(rid);
  }

  direct(p: ExportPerson): string {
    return this.chat(p.recipientId);
  }

  private chat(recipientId: string): string {
    const id = String(this.nextId++);
    this.frames.push({ chat: { id, recipientId } });
    return id;
  }

  message(
    chatId: string,
    author: ExportPerson,
    dateSent: number,
    content: {
      body?: string;
      mentions?: ExportPerson[];
      reactions?: { from: ExportPerson; emoji: string; at: number }[];
      attachments?: { contentType: string; flag?: 'GIF' | 'VOICE_MESSAGE'; seconds?: number }[];
      quote?: { author: ExportPerson; sentAt: number };
      revisions?: number;
    } = {},
  ) {
    const outgoing = author === this.self;
    this.items.push({
      chatItem: {
        chatId,
        authorId: author.recipientId,
        dateSent: String(dateSent),
        ...(outgoing ? { outgoing: { sendStatus: [] } } : { incoming: { dateReceived: String(dateSent + 1000) } }),
        ...(content.revisions ? { revisions: Array.from({ length: content.revisions }, () => ({})) } : {}),
        standardMessage: {
          ...(content.body !== undefined
            ? {
                text: {
                  body: content.body,
                  ...(content.mentions?.length
                    ? { bodyRanges: content.mentions.map((m) => ({ start: 0, length: 1, mentionAci: uuidToB64(m.aci) })) }
                    : {}),
                },
              }
            : {}),
          ...(content.attachments
            ? {
                attachments: content.attachments.map((a) => ({
                  ...(a.flag ? { flag: a.flag } : {}),
                  pointer: { contentType: a.contentType, ...(a.seconds ? { audioDurationSeconds: a.seconds } : {}) },
                })),
              }
            : {}),
          ...(content.quote ? { quote: { authorId: content.quote.author.recipientId, targetSentTimestamp: String(content.quote.sentAt), type: 'NORMAL' } } : {}),
          ...(content.reactions
            ? { reactions: content.reactions.map((r, i) => ({ authorId: r.from.recipientId, emoji: r.emoji, sentTimestamp: String(r.at), sortOrder: String(i) })) }
            : {}),
        },
      },
    });
  }

  raw(chatItem: Frame) {
    this.items.push({ chatItem });
  }

  lines(): string[] {
    return [...this.frames, ...this.items].map((f) => JSON.stringify(f));
  }

  text(): string {
    return this.lines().join('\n') + '\n';
  }
}
