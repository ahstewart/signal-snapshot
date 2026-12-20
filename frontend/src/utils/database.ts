/*
 Utility helpers for decrypting and processing the Signal Desktop database.
*/

import CryptoJS from 'crypto-js';
import { summarize, type ChatMessage } from './ai';

const shouldDebugDb =
    process.env.REACT_APP_DEBUG_DB === 'true' ||
    process.env.REACT_APP_DEBUG_EXPORT === 'true' ||
    process.env.NODE_ENV === 'development';

const log = (message: string, ...args: any[]) => {
    if (shouldDebugDb) {
        console.log(`[Database] ${message}`, ...args);
    }
};

// Simple logger to replace 'debug' package

// Efficiently convert CryptoJS WordArray to Uint8Array (avoids memory issues for large files)
function wordArrayToUint8Array(wordArray: CryptoJS.lib.WordArray): Uint8Array {
    const words = wordArray.words;
    const sigBytes = wordArray.sigBytes;
    const u8 = new Uint8Array(sigBytes);
    let i = 0;
    while (i < sigBytes) {
        const word = words[(i / 4) | 0];
        u8[i] = (word >> (24 - (i % 4) * 8)) & 0xff;
        i++;
    }
    return u8;
}

export interface SqlJsStatic {
  Database: new (data?: Uint8Array | null) => {
    exec(sql: string): any[];
    close(): void;
  };
}

// Singleton pattern for SQL.js initialization
let sqlJsInitPromise: Promise<SqlJsStatic> | null = null;

export async function getSqlJs(): Promise<SqlJsStatic> {
    if (sqlJsInitPromise) {
        return sqlJsInitPromise;
    }
    sqlJsInitPromise = (async () => {
        try {
            // Dynamically import the module to get the initializer function.
            const sqlJsModule = await import('sql.js');
            // Support both ESM and CommonJS builds
            const initSqlJs: any = sqlJsModule.default || sqlJsModule;
            const SQL = await initSqlJs({
                locateFile: (file: string) => `${process.env.PUBLIC_URL}/${file}`
            });
            return SQL;
        } catch (err) {
            console.error('Failed to initialize sql.js:', err);
            // Reset promise on failure to allow future retries
            sqlJsInitPromise = null;
            throw err;
        }
    })();
    return sqlJsInitPromise;
}

export const initializeSQL = async () => {
    return getSqlJs();
};

export async function createDatabaseFromBuffer(dbBuffer: ArrayBuffer) {
    const SQL = await getSqlJs();
    return new SQL.Database(new Uint8Array(dbBuffer));
}

export interface Conversation {
    id: string;
    name: string;
    summary?: string;
    memberCount?: number;
    messageCount?: number;
    active_at?: string | null;
    avgMessagesPerDay?: number;
    firstMessage?: string;
    lastMessage?: string;
}

export interface Award {
    winner: string | null;
    count: number;
}

export interface UserActivity {
    name: string;
    count: number;
}

export interface EmotionUserData {
    name: string;
    totalReacts: number;
    rate: number;
    score: number;
    rawRate?: number;
}

export interface AnalyticsData {
    all_conversations: Conversation[];
    message_counts: {
        by_day: Record<string, number>;
        by_hour: Record<string, number>;
    };
    top_conversations: {
        name: string;
        count: number;
    }[];
    kpis: {
        total_messages: number;
        total_conversations: number;
        avg_messages_per_day: number;
        total_members: number;
    };
    reactions: {
        total_reactions: number;
        top_emojis: { emoji: string; count: number }[];
        top_emojis_by_author: Record<string, { emoji: string; count: number }[]>;
    };
    awards: {
        most_messages_sent: Award;
        most_reactions_given: Award;
        most_reactions_received: Award;
        most_mentioned: Award;
        most_mentions_made: Award;
        most_media_sent: Award;
        most_night_owl: Award;
        most_early_bird: Award;
        longest_avg_message: Award;
        hottest_newbie: Award;
        lurker: Award;
        most_unique_emojis: Award;
        quiet_guy: Award;
        emotion_freak: Award;
        gayest: Award;
        putting_from_the_rough: Award;
    };
    funniestUsers: EmotionUserData[];
    mostShockingUsers: EmotionUserData[];
    mostLovedUsers: EmotionUserData[];
    mostDislikedUsers: EmotionUserData[];
    mostRandyUsers: EmotionUserData[];
    mostThirstyUsers: EmotionUserData[]; 
    topUsersByMessageCount: UserActivity[];
    topUsersByReactionCount: UserActivity[];
    userNamesById: Record<string, string>;
}

export type ProgressCallback = (progress: number, description: string) => void;

async function tryDecrypt(
    encrypted: ArrayBuffer,
    key: CryptoJS.lib.WordArray,
    iv: CryptoJS.lib.WordArray,
    mode: any,
    padding: any,
    description: string,
    onProgress?: ProgressCallback
): Promise<ArrayBuffer | null> {
    try {
        log(`[Decrypt] Trying decryption with ${description}`);
        if (onProgress) onProgress(0, `Starting ${description}...`);
        
        const CHUNK_SIZE = 1024 * 1024;
        const ciphertext = CryptoJS.lib.WordArray.create(encrypted.slice(iv.sigBytes / 4));
        
        if (onProgress) onProgress(10, 'Initializing decryption...');
        
        let decrypted: CryptoJS.lib.WordArray;
        
        if (ciphertext.sigBytes > CHUNK_SIZE * 2) {
            if (onProgress) onProgress(20, 'Decrypting in chunks...');
            const totalChunks = Math.ceil(ciphertext.sigBytes / CHUNK_SIZE);
            const chunks: CryptoJS.lib.WordArray[] = [];
            
            for (let i = 0; i < totalChunks; i++) {
                const start = i * CHUNK_SIZE;
                const end = Math.min(start + CHUNK_SIZE, ciphertext.sigBytes);
                const chunk = CryptoJS.lib.WordArray.create(ciphertext.words.slice(start / 4, end / 4));
                
                if (onProgress) {
                    const progress = 20 + (i / totalChunks) * 70;
                    onProgress(progress, `Decrypting chunk ${i + 1} of ${totalChunks}...`);
                }
                
                const chunkDecrypted = CryptoJS.AES.decrypt(
                    { ciphertext: chunk } as any,
                    key,
                    { 
                        iv: i === 0 ? iv : CryptoJS.lib.WordArray.random(16), 
                        mode: CryptoJS.mode.CBC,
                        padding: i === totalChunks - 1 ? padding : CryptoJS.pad.NoPadding
                    }
                );
                
                chunks.push(chunkDecrypted);
                await new Promise(resolve => setTimeout(resolve, 0));
            }
            decrypted = chunks.reduce((result, chunk) => { result.concat(chunk); return result; }, CryptoJS.lib.WordArray.create());
        } else {
            if (onProgress) onProgress(20, 'Decrypting...');
            decrypted = CryptoJS.AES.decrypt({ ciphertext } as any, key, { iv, mode, padding });
            if (onProgress) onProgress(90, 'Processing decrypted data...');
        }

        if (!decrypted || decrypted.sigBytes === 0) return null;
        if (onProgress) onProgress(95, 'Converting data...');
        const decryptedArray = wordArrayToUint8Array(decrypted);
        const decryptedBuffer = decryptedArray.slice().buffer as ArrayBuffer;

        if (decryptedBuffer.byteLength > 16) {
            const header = new Uint8Array(decryptedBuffer, 0, 16);
            const sqliteHeader = new TextEncoder().encode('SQLite format 3\0');
            let isSqlite = true;
            for (let i = 0; i < sqliteHeader.length; i++) {
                if (header[i] !== sqliteHeader[i]) { isSqlite = false; break; }
            }
            if (isSqlite) return decryptedBuffer;
        }
        return null;
    } catch (error) {
        log(`[Decrypt] Error with ${description}:`, error);
        return null;
    }
}

export async function decryptDatabase(encrypted: ArrayBuffer, password: string, onProgress?: ProgressCallback): Promise<ArrayBuffer> {
    try {
        const updateProgress = (progress: number, description: string) => { if (onProgress) onProgress(Math.min(100, Math.max(0, progress)), description); };
        updateProgress(0, 'Starting decryption...');
        const cleanKey = password.replace(/\s+/g, '').toLowerCase();
        if (!/^[0-9a-f]+$/.test(cleanKey)) throw new Error('Invalid key format.');
        
        const iv = CryptoJS.lib.WordArray.create(encrypted.slice(0, 16));
        
        const keyVariants = [
            { length: 32, desc: '32-byte key (AES-256)', weight: 3 },
            { length: 24, desc: '24-byte key (AES-192)', weight: 2 },
            { length: 16, desc: '16-byte key (AES-128)', weight: 1 },
        ];
        const totalAttempts = keyVariants.reduce((sum, v) => sum + v.weight * 3, 0);
        let currentAttempt = 0;

        for (const variant of keyVariants) {
            const keyHex = cleanKey.substring(0, variant.length * 2).padEnd(variant.length * 2, '0');
            const key = CryptoJS.enc.Hex.parse(keyHex);
            
            const modePaddingCombinations = [
                { mode: CryptoJS.mode.CBC, padding: CryptoJS.pad.Pkcs7, desc: 'CBC with PKCS7' },
                { mode: CryptoJS.mode.CBC, padding: CryptoJS.pad.NoPadding, desc: 'CBC with NoPadding' },
                { mode: CryptoJS.mode.CTR, padding: CryptoJS.pad.NoPadding, desc: 'CTR with NoPadding' },
            ];
            
            for (const { mode, padding, desc } of modePaddingCombinations) {
                const attemptIndex = currentAttempt;
                const result = await tryDecrypt(encrypted, key, iv, mode, padding, `${variant.desc}, ${desc}`, (progress, description) => {
                     const minProgress = (attemptIndex / totalAttempts) * 90 + 10;
                     const maxProgress = ((attemptIndex + 1) / totalAttempts) * 90 + 10;
                     const scaledProgress = minProgress + (maxProgress - minProgress) * (progress / 100);
                     updateProgress(scaledProgress, description);
                });
                currentAttempt++;
                if (result) {
                    updateProgress(100, 'Decryption successful!');
                    return result;
                }
            }
        }
        throw new Error('Failed to decrypt database.');
    } catch (error) {
        throw new Error('Failed to decrypt database.');
    }
}

export async function loadDatabase(
    dbBuffer: ArrayBuffer,
    key?: string,
    conversationIds?: string[],
    dateRange?: { startMs?: number; endMs?: number },
    onProgress?: ProgressCallback
): Promise<AnalyticsData> {
    try {
        const sqliteHeader = new Uint8Array([0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66, 0x6f, 0x72, 0x6d, 0x61, 0x74, 0x20, 0x33, 0x00]);
        const fileHeader = new Uint8Array(dbBuffer.slice(0, 16));
        const isDecrypted = fileHeader.length === sqliteHeader.length && fileHeader.every((byte, i) => byte === sqliteHeader[i]);

        if (isDecrypted) {
            if (onProgress) onProgress(50, 'Processing database...');
            const result = await processDatabase(dbBuffer, conversationIds, dateRange, onProgress);
            if (onProgress) onProgress(100, 'Database processed successfully');
            return result;
        } else if (key) {
            if (onProgress) onProgress(0, 'Starting database decryption...');
            const decryptedBuffer = await decryptDatabase(dbBuffer, key, (progress, message) => {
                const scaledProgress = Math.floor(progress * 0.8);
                if (onProgress) onProgress(scaledProgress, message);
            });
            if (onProgress) onProgress(85, 'Processing decrypted data...');
            const result = await processDatabase(decryptedBuffer, conversationIds, dateRange, onProgress);
            if (onProgress) onProgress(100, 'Database processed successfully');
            return result;
        } else {
            if (onProgress) onProgress(100, 'Error: Database is encrypted but no key provided');
            throw new Error('This database is encrypted. Please provide a key.');
        }
    } catch (error) {
        if (onProgress) onProgress(100, 'Error processing database');
        throw error;
    }
}

export async function processDatabase(
    dbBuffer: ArrayBuffer,
    conversationIds?: string[],
    dateRange?: { startMs?: number; endMs?: number },
    onProgress?: ProgressCallback
): Promise<AnalyticsData> {
    log('Starting database processing');
    if (onProgress) onProgress(0, 'Initializing database processing...');
    
    try {
        if (onProgress) onProgress(10, 'Creating database from buffer...');
        const db = await createDatabaseFromBuffer(dbBuffer);
        
        if (onProgress) onProgress(20, 'Database loaded, processing data...');
        const execAndLog = (sql: string) => {
            try {
                return db.exec(sql);
            } catch (err) {
                console.error('[Database] SQL execution failed', { sql, err });
                if (shouldDebugDb) {
                    try {
                        const pragma = db.exec('PRAGMA table_info(messages)');
                        const messageCols = (pragma?.[0]?.values || []).map((row: any[]) => row?.[1]).filter(Boolean);
                        console.error('[Database] messages table columns (PRAGMA table_info)', messageCols);
                    } catch (pragmaErr) {
                        console.error('[Database] Failed to read PRAGMA table_info(messages)', pragmaErr);
                    }
                }
                throw err;
            }
        };
        
        // Detect which timestamp column exists in the messages table
        const detectMessagesTimestampColumn = (): string => {
            try {
                const pragmaResult = execAndLog('PRAGMA table_info(messages)');
                const columns = new Set<string>();
                pragmaResult?.[0]?.values?.forEach((row: any[]) => {
                    if (row?.[1] && typeof row[1] === 'string') {
                        columns.add(row[1]);
                    }
                });
                if (columns.has('sent_at')) return 'sent_at';
                if (columns.has('date_sent')) return 'date_sent';
                if (columns.has('received_at')) return 'received_at';
                return 'sent_at'; // fallback
            } catch (e) {
                log('Failed to detect timestamp column, using sent_at as fallback', e);
                return 'sent_at';
            }
        };
        
        const msgTimestampCol = detectMessagesTimestampColumn();
        log('Detected messages timestamp column:', msgTimestampCol);
        if (shouldDebugDb) {
            try {
                const pragma = execAndLog('PRAGMA table_info(messages)');
                const messageCols = (pragma?.[0]?.values || []).map((row: any[]) => row?.[1]).filter(Boolean);
                log('messages table columns (PRAGMA table_info):', messageCols);
            } catch {
                // ignore
            }
        }

        const buildWhereClause = (tableAlias = '', idColumn = 'conversationId', additionalWhere = '') => {
            const hasFilters = conversationIds && conversationIds.length > 0;
            let whereClauses = [];
            if (hasFilters) {
                const ids = conversationIds!.map(id => `'${id}'`).join(',');
                const prefix = tableAlias ? `${tableAlias}.` : '';
                whereClauses.push(`${prefix}${idColumn} IN (${ids})`);
            }
            if (additionalWhere) whereClauses.push(additionalWhere);
            return whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
        };

        const dateClauseForAlias = (alias = '', column = 'sent_at') => {
            if (!dateRange || (!dateRange.startMs && !dateRange.endMs)) return '';
            const prefix = alias ? `${alias}.` : '';
            const clauses: string[] = [];
            if (dateRange.startMs) clauses.push(`${prefix}${column} >= ${dateRange.startMs}`);
            if (dateRange.endMs) clauses.push(`${prefix}${column} <= ${dateRange.endMs}`);
            return clauses.join(' AND ');
        };

        const messagesDateClause = dateClauseForAlias('messages', msgTimestampCol);
        const messagesJoinDateClause = dateClauseForAlias('m', msgTimestampCol);
        const reactionsDateClause = dateClauseForAlias('reactions', 'messageReceivedAt');
        const messagesWhereClause = buildWhereClause('messages', 'conversationId', ['sourceServiceId IS NOT NULL', messagesDateClause].filter(Boolean).join(' AND '));
        const conversationsWhereClause = buildWhereClause('', 'id');
        const messagesJoinWhereClause = buildWhereClause('m', 'conversationId', ['m.sourceServiceId IS NOT NULL', messagesJoinDateClause].filter(Boolean).join(' AND '));

        const analytics: AnalyticsData = {
            all_conversations: [],
            message_counts: { by_day: {}, by_hour: {} },
            top_conversations: [],
            kpis: { total_messages: 0, total_conversations: 0, avg_messages_per_day: 0, total_members: 0 },
            reactions: { total_reactions: 0, top_emojis: [], top_emojis_by_author: {} },
            awards: {
                most_messages_sent: { winner: null, count: 0 },
                most_reactions_given: { winner: null, count: 0 },
                most_reactions_received: { winner: null, count: 0 },
                most_mentioned: { winner: null, count: 0 },
                most_mentions_made: { winner: null, count: 0 },
                most_media_sent: { winner: null, count: 0 },
                most_night_owl: { winner: null, count: 0 },
                most_early_bird: { winner: null, count: 0 },
                longest_avg_message: { winner: null, count: 0 },
                hottest_newbie: { winner: null, count: 0 },
                lurker: { winner: null, count: 0 },
                most_unique_emojis: { winner: null, count: 0 },
                quiet_guy: { winner: null, count: 0 },
                emotion_freak: { winner: null, count: 0 },
                gayest: { winner: null, count: 0 },
                putting_from_the_rough: { winner: null, count: 0 },
            },
            funniestUsers: [],
            mostShockingUsers: [],
            mostLovedUsers: [],
            mostDislikedUsers: [],
            mostRandyUsers: [],
            mostThirstyUsers: [],
            topUsersByMessageCount: [],
            topUsersByReactionCount: [],
            userNamesById: {},
        };

        const nameMappingQuery = `SELECT id, serviceId, profileFullName, profileName FROM conversations WHERE type = 'private'`;
        const nameMappingResults = execAndLog(nameMappingQuery);
        if (nameMappingResults[0]) {
            nameMappingResults[0].values.forEach(([id, serviceId, profileFullName, profileName]: [string, string, string, string]) => {
                const name = (profileFullName || profileName || '').trim();
                if (name) {
                    if (id) analytics.userNamesById[id] = name;
                    if (serviceId) analytics.userNamesById[serviceId] = name;
                }
            });
        }

        const groupConversationsQuery = `SELECT id, name, type, active_at, json_extract(json, '$.messageCount') as messageCount, CASE WHEN members IS NULL OR members = '' THEN 0 ELSE (LENGTH(members) - LENGTH(REPLACE(members, ' ', ''))) + 1 END as memberCount FROM conversations WHERE type != 'private' ${conversationsWhereClause ? conversationsWhereClause.replace('WHERE', 'AND') : ''} ORDER BY messageCount DESC`;
        const groupConversationsResults = execAndLog(groupConversationsQuery);
        let groupConversations: Conversation[] = [];
        if (groupConversationsResults[0]) {
            groupConversations = groupConversationsResults[0].values.map(([id, name, type, active_at, messageCount, memberCount]: any) => {
                let daysActive = 1;
                if (active_at) { const start = new Date(active_at); const now = new Date(); const diff = (now.getTime() - start.getTime()) / (1000 * 60 * 60 * 24); daysActive = Math.max(1, Math.round(diff)); }
                return { id, name: analytics.userNamesById[id] || name || 'Unknown Conversation', type, active_at, messageCount: messageCount || 0, memberCount: memberCount || 0, avgMessagesPerDay: messageCount && daysActive ? Math.round(messageCount / daysActive) : 0 };
            });
        }
        const privateConversationsQuery = `SELECT id, name, type, active_at, json_extract(json, '$.messageCount') as messageCount, NULL as memberCount, active_at FROM conversations WHERE type = 'private' AND active_at IS NOT NULL ${conversationsWhereClause ? conversationsWhereClause.replace('WHERE', 'AND') : ''} ORDER BY messageCount DESC`;
        const privateConversationsResults = execAndLog(privateConversationsQuery);
        let privateConversations: Conversation[] = [];
        if (privateConversationsResults[0]) {
            privateConversations = privateConversationsResults[0].values.map(([id, name, type, active_at, messageCount, memberCount]: any) => {
                let daysActive = 1;
                if (active_at) { const start = new Date(active_at); const now = new Date(); const diff = (now.getTime() - start.getTime()) / (1000 * 60 * 60 * 24); daysActive = Math.max(1, Math.round(diff)); }
                return { id, name: analytics.userNamesById[id] || name || 'Unknown Conversation', type, active_at, messageCount: messageCount || 0, memberCount: memberCount || 0, avgMessagesPerDay: messageCount && daysActive ? Math.round(messageCount / daysActive) : 0 };
            });
        }
        analytics.all_conversations = [...groupConversations, ...privateConversations];

        // When exporting with filters, the conversation json_extract(json,'$.messageCount') values
        // represent lifetime counts. Recompute per-conversation counts from the messages table
        // so the snapshot reflects only the selected conversation/date-range slice.
        if ((conversationIds && conversationIds.length) || (dateRange && (dateRange.startMs || dateRange.endMs))) {
            const filteredConvoMsgWhere = buildWhereClause('messages', 'conversationId', messagesDateClause);
            const convoMsgCountsRes = execAndLog(`
                SELECT conversationId, COUNT(*) as count
                FROM messages
                ${filteredConvoMsgWhere}
                GROUP BY conversationId
            `);

            const convoMsgCounts: Record<string, number> = {};
            if (convoMsgCountsRes?.[0]?.values) {
                convoMsgCountsRes[0].values.forEach(([conversationId, count]: [string, number]) => {
                    if (conversationId) convoMsgCounts[conversationId] = count;
                });
            }

            const msPerDay = 86400000;
            let rangeDays: number | null = null;
            if (dateRange?.startMs && dateRange?.endMs) {
                rangeDays = Math.max(1, Math.floor((dateRange.endMs - dateRange.startMs) / msPerDay) + 1);
            }

            analytics.all_conversations = analytics.all_conversations
                .map((c) => {
                    const count = convoMsgCounts[c.id] ?? 0;
                    const avgMessagesPerDay = rangeDays ? Math.round(count / rangeDays) : (c.avgMessagesPerDay ?? 0);
                    return { ...c, messageCount: count, avgMessagesPerDay };
                })
                .sort((a, b) => (b.messageCount || 0) - (a.messageCount || 0));
        }

        if (conversationIds && conversationIds.length === 1) {
            const targetId = conversationIds[0];
            const targetConvo = analytics.all_conversations.find(c => c.id === targetId);
            
            if (targetConvo) {
                if (onProgress) onProgress(40, `Generating AI summary for ${targetConvo.name}...`);
                const summaryQuery = `SELECT json_extract(json, '$.sourceName') as author, json_extract(json, '$.body') as body FROM messages WHERE conversationId = '${targetId}' AND json_extract(json, '$.body') IS NOT NULL ORDER BY ${msgTimestampCol} DESC LIMIT 1000`;
                const summaryRes = execAndLog(summaryQuery);
                if (summaryRes[0]?.values?.length) {
                    const rows = [...summaryRes[0].values].reverse();
                    const messagesForAi: ChatMessage[] = rows.map(([author, body]: any[]) => ({ Author: author || 'Unknown', Body: body })).filter(msg => msg.Body && msg.Body.length > 3);
                    try {
                        const summaryText = await summarize(messagesForAi, (p: any) => { if (onProgress && p && p.status) { onProgress(40, `AI: ${p.status}`); } }, targetId);
                        if (summaryText) { targetConvo.summary = summaryText; }
                    } catch (e) { console.error('Summarization failed', e); }
                }
            }
        }

        if (onProgress) onProgress(50, 'Analyzing message patterns...');
        const byDayResults = execAndLog(`SELECT DATE(${msgTimestampCol}/1000, 'unixepoch') as date, COUNT(*) as count FROM messages ${messagesWhereClause} GROUP BY date ORDER BY date ASC`);
        const byHourResults = execAndLog(`SELECT strftime('%H', ${msgTimestampCol}/1000, 'unixepoch') as hour, COUNT(*) as count FROM messages ${messagesWhereClause} GROUP BY hour ORDER BY hour ASC`);
        const topConvoResults = execAndLog(`SELECT COALESCE(c.name, c.profileName, c.e164, c.id) as name, COUNT(m.rowid) as count FROM messages m JOIN conversations c ON m.conversationId = c.id ${messagesJoinWhereClause} GROUP BY name ORDER BY count DESC LIMIT 5`);
        const kpiResults = execAndLog(`SELECT (SELECT COUNT(*) FROM messages ${messagesWhereClause}) as total_messages, (SELECT COUNT(*) FROM conversations ${conversationsWhereClause}) as total_conversations`);
        const filteredReactionsWhereClause = buildWhereClause('r', 'conversationId');
        const reactionResults = execAndLog(`SELECT r.emoji, c.profileFullName, COUNT(*) as count FROM reactions as r JOIN conversations as c on r.fromId = c.id ${filteredReactionsWhereClause} GROUP BY r.emoji, c.profileFullName`);

        if (byDayResults[0]) analytics.message_counts.by_day = Object.fromEntries(byDayResults[0].values);
        if (byHourResults[0]) analytics.message_counts.by_hour = Object.fromEntries(byHourResults[0].values);
        if (topConvoResults[0]) analytics.top_conversations = topConvoResults[0].values.map(([name, count]: [string, number]) => ({ name, count }));

        const total_members = analytics.all_conversations.reduce((sum, convo) => sum + (convo.memberCount || 0), 0);
        
        if (kpiResults[0]) {
            const [total_messages, total_conversations] = kpiResults[0].values[0] as [number, number];
            analytics.kpis = {
                total_messages,
                total_conversations,
                avg_messages_per_day: Object.keys(analytics.message_counts.by_day).length ? Math.round(total_messages / Object.keys(analytics.message_counts.by_day).length) : 0,
                total_members: total_members,
            };
        }

        if (reactionResults[0]) {
            const emojiCounts: Record<string, number> = {};
            const authorEmojiCounts: Record<string, Record<string, number>> = {};
            reactionResults[0].values.forEach(([emoji, fromId, count]: [string, string, number]) => {
                analytics.reactions.total_reactions += count;
                emojiCounts[emoji] = (emojiCounts[emoji] || 0) + count;
                if (!authorEmojiCounts[fromId]) authorEmojiCounts[fromId] = {};
                authorEmojiCounts[fromId][emoji] = (authorEmojiCounts[fromId][emoji] || 0) + count;
            });
            analytics.reactions.top_emojis = Object.entries(emojiCounts).sort(([, a], [, b]) => b - a).slice(0, 10).map(([emoji, count]) => ({ emoji, count }));
            for (const authorId in authorEmojiCounts) {
                analytics.reactions.top_emojis_by_author[authorId] = Object.entries(authorEmojiCounts[authorId]).sort(([, a], [, b]) => b - a).slice(0, 3).map(([emoji, count]) => ({ emoji, count }));
            }
        }

        if (onProgress) onProgress(80, 'Generating awards...');
        
        const debugAwards = process.env.REACT_APP_DEBUG_AWARDS === 'true';

        const logAwardQuery = (award: string, sql: string, results: any[]) => {
            if (!debugAwards) return;
            const first = results?.[0];
            const columns = first?.columns;
            const values = Array.isArray(first?.values) ? first.values : [];
            log(`[Awards] ${award} query`, {
                conversationIdsCount: conversationIds?.length ?? 0,
                dateRange,
                sql,
                columns,
                rowCount: values.length,
                sampleRows: values.slice(0, 5),
            });
        };

        const logAwardParsed = (award: string, parsed: Award | null, raw?: any) => {
            if (!debugAwards) return;
            log(`[Awards] ${award} parsed`, { raw, parsed });
        };
        
        // Define base where clauses for award queries
        const msgWhere = buildWhereClause('messages', 'conversationId', ['sourceServiceId IS NOT NULL', messagesDateClause].filter(Boolean).join(' AND '));
        const reactWhere = buildWhereClause('reactions', 'conversationId', ['fromId IS NOT NULL', reactionsDateClause].filter(Boolean).join(' AND '));
        const reactRecvWhere = buildWhereClause('reactions', 'conversationId', ['targetAuthorAci IS NOT NULL', reactionsDateClause].filter(Boolean).join(' AND '));
        
        const mentionWhere = buildWhereClause('m', 'conversationId', ['mn.mentionAci IS NOT NULL', messagesJoinDateClause].filter(Boolean).join(' AND '));
        const mentionMadeWhere = buildWhereClause('m', 'conversationId', ['m.sourceServiceId IS NOT NULL', messagesJoinDateClause].filter(Boolean).join(' AND '));
        const mediaWhere = buildWhereClause('messages', 'conversationId', ['hasAttachments = 1 AND sourceServiceId IS NOT NULL', messagesDateClause].filter(Boolean).join(' AND '));
        
        // --- Custom Where Clauses for Time-Based Awards ---
        // Note: Using Pacific Time (UTC-7) modifier in SQLite
        const avgLenWhere = buildWhereClause('messages', 'conversationId', ["sourceServiceId IS NOT NULL AND body IS NOT NULL", messagesDateClause].filter(Boolean).join(' AND '));
        
        const awardQueries = {
            most_messages_sent: `SELECT sourceServiceId, COUNT(*) as count FROM messages ${msgWhere} GROUP BY sourceServiceId ORDER BY count DESC LIMIT 1`,
            most_reactions_given: `SELECT fromId, COUNT(*) as count FROM reactions ${reactWhere} GROUP BY fromId ORDER BY count DESC LIMIT 1`,
            most_reactions_received: `SELECT targetAuthorAci, COUNT(*) as count FROM reactions ${reactRecvWhere} GROUP BY targetAuthorAci ORDER BY count DESC LIMIT 1`,
            most_mentioned: `SELECT mn.mentionAci, COUNT(*) as count FROM mentions mn JOIN messages m ON mn.messageId = m.id ${mentionWhere} GROUP BY mn.mentionAci ORDER BY count DESC LIMIT 1`,
            most_mentions_made: `SELECT m.sourceServiceId, COUNT(mn.mentionAci) as count FROM mentions mn JOIN messages m ON mn.messageId = m.id ${mentionMadeWhere} GROUP BY m.sourceServiceId ORDER BY count DESC LIMIT 1`,
            most_media_sent: `SELECT sourceServiceId, COUNT(*) as count FROM messages ${mediaWhere} GROUP BY sourceServiceId ORDER BY count DESC LIMIT 1`,
            
            // --- New Awards ---
            // Night Owl: 12AM-5AM Pacific
            most_night_owl: `
                SELECT sourceServiceId, 
                ROUND(CAST(SUM(CASE WHEN strftime('%H', ${msgTimestampCol}/1000, 'unixepoch', '-7 hours') BETWEEN '00' AND '04' THEN 1 ELSE 0 END) AS FLOAT) * 100.0 / COUNT(*), 1) as count 
                FROM messages ${msgWhere} 
                GROUP BY sourceServiceId 
                HAVING COUNT(*) > 50 
                ORDER BY count DESC 
                LIMIT 1`,

            // Early Bird: 5AM-9AM Pacific
            most_early_bird: `
                SELECT sourceServiceId, 
                ROUND(CAST(SUM(CASE WHEN strftime('%H', ${msgTimestampCol}/1000, 'unixepoch', '-7 hours') BETWEEN '05' AND '08' THEN 1 ELSE 0 END) AS FLOAT) * 100.0 / COUNT(*), 1) as count 
                FROM messages ${msgWhere} 
                GROUP BY sourceServiceId 
                HAVING COUNT(*) > 50 
                ORDER BY count DESC 
                LIMIT 1`,
            
            longest_avg_message: `SELECT sourceServiceId, CAST(AVG(LENGTH(body)) AS INTEGER) as count FROM messages ${avgLenWhere} GROUP BY sourceServiceId HAVING COUNT(*) > 10 ORDER BY count DESC LIMIT 1`,
            
            // Hottest Newbie: Joined in 2025 (first message >= Jan 1 2025)
            hottest_newbie: `
                WITH per_user AS (
                    SELECT
                        sourceServiceId,
                        COUNT(*) AS msg_count,
                        MIN(${msgTimestampCol}) AS first_sent_at,
                        MAX(${msgTimestampCol}) AS last_sent_at
                    FROM messages
                    ${msgWhere}
                    GROUP BY sourceServiceId
                    HAVING MIN(${msgTimestampCol}) >= 1735689600000
                )
                SELECT
                    sourceServiceId,
                    ROUND(
                        CAST(msg_count AS FLOAT) /
                        (
                            CASE
                                WHEN (last_sent_at - first_sent_at) < 86400000 THEN 1.0
                                ELSE (last_sent_at - first_sent_at) / 86400000.0
                            END
                        ),
                        2
                    ) AS count
                FROM per_user
                ORDER BY count DESC
                LIMIT 1
            `,
            
            // Lurker: Highest Ratio of Reactions Given to Messages Sent (min 5 reactions)
            // Formula emphasizes low message counts by squaring the denominator
            lurker: `
                SELECT
                    r.fromId,
                    ROUND(CAST(r.react_count AS FLOAT) / POWER(IFNULL(m.msg_count, 0) + 1, 1), 4) as count
                FROM (
                    SELECT fromId, COUNT(*) as react_count 
                    FROM reactions 
                    ${reactWhere}
                    GROUP BY fromId
                ) r
                LEFT JOIN (
                    SELECT
                        c.id as fromId,
                        COUNT(m.id) as msg_count
                    FROM conversations c
                    JOIN messages m ON m.sourceServiceId = c.serviceId
                    ${msgWhere ? msgWhere.replaceAll('messages.', 'm.') : ''}
                    ${msgWhere ? 'AND' : 'WHERE'} c.type = 'private'
                    GROUP BY c.id
                ) m
                ON r.fromId = m.fromId
                WHERE r.react_count > 5
                ORDER BY count DESC
                LIMIT 1
            `,
            
            // Most Unique Emojis Used
            most_unique_emojis: `
                SELECT fromId, COUNT(emoji) as count 
                FROM reactions
                ${reactWhere} AND emoji = '📁'
                GROUP BY fromId 
                ORDER BY count DESC 
                LIMIT 1
            `,
            
            // Quiet Guy: Least number of messages (but not zero)
            quiet_guy: `
                SELECT sourceServiceId, COUNT(*) as count
                FROM messages
                ${msgWhere}
                GROUP BY sourceServiceId
                HAVING count > 0
                ORDER BY count ASC
                LIMIT 1
            `,
            
            // Emotion Freak: Least number of reactions given (requires at least one message sent and at least one reaction)
            emotion_freak: `
                SELECT fromId as userId, COUNT(*) as count
                FROM reactions
                ${reactWhere}
                GROUP BY fromId
                HAVING count > 0
                ORDER BY count ASC
                LIMIT 1
            `,
            
            // Gayest: Most messages containing "happy"
            gayest: `
                SELECT sourceServiceId, COUNT(*) as count
                FROM messages
                ${msgWhere}
                ${msgWhere ? 'AND' : 'WHERE'} body LIKE '%happy%'
                GROUP BY sourceServiceId
                ORDER BY count DESC
                LIMIT 1
            `,
            
            // Putting From the Rough: Most messages containing "balls"
            putting_from_the_rough: `
                SELECT sourceServiceId, COUNT(*) as count
                FROM messages
                ${msgWhere}
                ${msgWhere ? 'AND' : 'WHERE'} body LIKE '%balls%'
                GROUP BY sourceServiceId
                ORDER BY count DESC
                LIMIT 1
            `
        };

        interface AwardResult {
            award: string;
            result: [string, number] | undefined;
        }

        const awardResults = await Promise.all<AwardResult>(
            Object.entries(awardQueries).map(async ([award, query]): Promise<AwardResult> => {
                const results = execAndLog(query);
                logAwardQuery(award, query, results);
                return {
                    award,
                    result: results[0]?.values[0] as [string, number] | undefined
                };
            })
        );

        awardResults.forEach(({ award, result }: AwardResult) => {
            if (result) {
                let [winner, count] = result;
                if (analytics.userNamesById[winner]) {
                    winner = analytics.userNamesById[winner];
                }
                
                // Format float ratios to 2 decimals for Lurker award
                if (award === 'lurker') {
                    count = parseFloat(count.toFixed(2));
                }
                
                (analytics.awards as any)[award] = { winner, count };
                logAwardParsed(award, { winner, count }, result);
            } else {
                logAwardParsed(award, null, result);
            }
        });

        if (onProgress) onProgress(90, 'Finalizing analysis...');
        log('Analytics data generated successfully');
        if (onProgress) onProgress(100, 'Analysis complete!');

        if (onProgress) onProgress(95, 'Calculating emotion rankings...');
        const emotionRankings = calculateEmotionRankings(db, analytics.userNamesById, buildWhereClause);
        analytics.funniestUsers = emotionRankings.funniestUsers;
        analytics.mostShockingUsers = emotionRankings.mostShockingUsers;
        analytics.mostLovedUsers = emotionRankings.mostLovedUsers;
        analytics.mostDislikedUsers = emotionRankings.mostDislikedUsers;
        analytics.mostRandyUsers = emotionRankings.mostRandyUsers;
        analytics.mostThirstyUsers = emotionRankings.mostThirstyUsers;

        if (onProgress) onProgress(97, 'Calculating top users...');

        const topUsersByMessageQuery = `
            SELECT sourceServiceId, COUNT(*) as count
            FROM messages
            ${buildWhereClause('messages', 'conversationId', 'sourceServiceId IS NOT NULL')}
            GROUP BY sourceServiceId
            ORDER BY count DESC
            LIMIT 10
        `;
        const topUsersByMessageResults = db.exec(topUsersByMessageQuery);
        if (topUsersByMessageResults[0]) {
            analytics.topUsersByMessageCount = topUsersByMessageResults[0].values.map(([id, count]: [string, number]) => ({
                name: analytics.userNamesById[id] || id,
                count,
            }));
        }

        const topUsersByReactionQuery = `
            SELECT fromId, COUNT(*) as count
            FROM reactions
            ${buildWhereClause('reactions', 'conversationId', 'fromId IS NOT NULL')}
            GROUP BY fromId
            ORDER BY count DESC
            LIMIT 10
        `;
        const topUsersByReactionResults = db.exec(topUsersByReactionQuery);
        if (topUsersByReactionResults[0]) {
            analytics.topUsersByReactionCount = topUsersByReactionResults[0].values.map(([id, count]: [string, number]) => ({
                name: analytics.userNamesById[id] || id,
                count,
            }));
        }

        return analytics;
    } catch (error) {
        console.error('Error processing database:', error);
        throw new Error('Failed to process database');
    }
}

function calculateEmotionRankings(db: any, userNamesById: Record<string, string>, buildWhereClause: (tableAlias?: string, idColumn?: string) => string) {
    const laughEmojis = ['😂', '🤣'];
    const shockEmojis = ['😮', '🤯', '😱'];
    const loveEmojis = ['❤️', '😍', '🥰'];
    const dislikeEmojis = ['👎'];
    const randyEmojis = ['🍆'];

    // Build ID mapping from conversations table to normalize IDs across messages and reactions
    const idMappingQuery = `SELECT id, serviceId FROM conversations WHERE type = 'private'`;
    const idMappingResults = db.exec(idMappingQuery);
    const idToServiceId: Record<string, string> = {};
    const serviceIdToId: Record<string, string> = {};
    if (idMappingResults[0] && idMappingResults[0].values) {
        idMappingResults[0].values.forEach(([id, serviceId]: [string, string]) => {
            if (id && serviceId) {
                idToServiceId[id] = serviceId;
                serviceIdToId[serviceId] = id;
            }
        });
    }

    // Normalize an ID to serviceId (the canonical key for message counts)
    const normalizeId = (id: string): string => {
        return idToServiceId[id] || id;
    };

    // Get total message counts for all users to calculate rates
    const messagesWhereClause = buildWhereClause('m', 'conversationId');
    const messageCountsQuery = `
        SELECT
            m.sourceServiceId as authorId,
            COUNT(m.id) as messageCount
        FROM messages m
        ${messagesWhereClause}
        ${messagesWhereClause ? 'AND' : 'WHERE'} m.sourceServiceId IS NOT NULL
        GROUP BY authorId;
    `;
    const messageCountsResults = db.exec(messageCountsQuery);
    const messageCountsByAuthor: Record<string, number> = {};
    if (messageCountsResults[0] && messageCountsResults[0].values) {
        messageCountsResults[0].values.forEach(([authorId, count]: [string, number]) => {
            if (authorId) {
                messageCountsByAuthor[authorId] = count;
            }
        });
    }

    const getRanking = (emojis: string[]): EmotionUserData[] => {
        const emojiList = emojis.map(e => `'${e}'`).join(',');
        const reactionsWhereClause = buildWhereClause('r', 'conversationId');

        const query = `
            SELECT
                r.targetAuthorAci as recipientId,
                COUNT(r.emoji) as reactionCount
            FROM reactions r
            ${reactionsWhereClause}
            ${reactionsWhereClause ? 'AND' : 'WHERE'} r.emoji IN (${emojiList})
            GROUP BY recipientId
            ORDER BY reactionCount DESC;
        `;

        const results = db.exec(query);
        if (!results[0] || !results[0].values) {
            return [];
        }

        return results[0].values.map(([recipientId, totalReacts]: [string, number]) => {
            const normalizedId = normalizeId(recipientId);
            const messageCount = messageCountsByAuthor[normalizedId] || 1; // Default to 1 to avoid division by zero
            const rate = totalReacts / messageCount;
            return {
                name: userNamesById[recipientId] || recipientId,
                totalReacts,
                rate: rate,
                score: rate * Math.log10(messageCount + 1) // Use a logarithmic scale to balance the score
            };
        }).sort((a: { score: number }, b: { score: number }) => b.score - a.score);
    };

    const getFunnyRanking = (emojis: string[]): EmotionUserData[] => {
        const emojiList = emojis.map(e => `'${e}'`).join(',');
        const reactionsWhereClause = buildWhereClause('r', 'conversationId');

        const query = `
            SELECT
                r.targetAuthorAci as recipientId,
                COUNT(r.emoji) as reactionCount,
                COUNT(DISTINCT r.messageId) as messageCount
            FROM reactions r
            ${reactionsWhereClause}
            ${reactionsWhereClause ? 'AND' : 'WHERE'} r.emoji IN (${emojiList})
            GROUP BY recipientId
            ORDER BY reactionCount DESC;
        `;

        const results = db.exec(query);
        if (!results[0] || !results[0].values) {
            return [];
        }

        return results[0].values.map(([recipientId, totalReacts, messageCount]: [string, number, number]) => {
            const denom = messageCount || 1;
            const rate = totalReacts / denom; // Adjusted rate: laughs per message that got at least 1 laugh
            const normalizedId = normalizeId(recipientId);
            const totalMessages = messageCountsByAuthor[normalizedId] || 0;
            const rawRate = totalMessages > 0 ? totalReacts / totalMessages : 0; // Raw rate: laughs per total message
            
            // Humor Score: combines raw rate and adjusted rate, with a penalty for low message counts
            // - Uses weighted geometric mean: adjustedRate is weighted 2x more than rawRate
            // - Multiplies by log10(totalMessages + 1) to reward users with more messages
            // - Users with very few messages get significantly lower scores
            const combinedRate = Math.pow(rawRate, 1/3) * Math.pow(rate, 2/3);
            const messagePenalty = Math.log10(Math.max(totalMessages, 1) + 1);
            const score = combinedRate * messagePenalty;
            
            return {
                name: userNamesById[recipientId] || recipientId,
                totalReacts,
                rate,
                score,
                rawRate
            };
        }).sort((a: { score: number }, b: { score: number }) => b.score - a.score);
    };

    // NEW: Ranking based on reaction GIVER
    const getGivingRanking = (emojis: string[]): EmotionUserData[] => {
        const emojiList = emojis.map(e => `'${e}'`).join(',');
        const reactionsWhereClause = buildWhereClause('r', 'conversationId');

        const query = `
            SELECT
                r.fromId as giverId,
                COUNT(r.emoji) as reactionCount
            FROM reactions r
            ${reactionsWhereClause}
            ${reactionsWhereClause ? 'AND' : 'WHERE'} r.emoji IN (${emojiList})
            GROUP BY giverId
            ORDER BY reactionCount DESC;
        `;

        const results = db.exec(query);
        if (!results[0] || !results[0].values) {
            return [];
        }

        return results[0].values.map(([giverId, totalReacts]: [string, number]) => {
            const normalizedId = normalizeId(giverId);
            const messageCount = messageCountsByAuthor[normalizedId] || 1; // Default to 1 to avoid division by zero
            // For giving ranking, maybe rate is reactions given per message sent?
            const rate = totalReacts / messageCount;
            return {
                name: userNamesById[giverId] || giverId,
                totalReacts,
                rate: rate,
                score: rate * Math.log10(messageCount + 1) // Use a logarithmic scale to balance the score
            };
        }).sort((a: { score: number }, b: { score: number }) => b.score - a.score);
    };

    return {
        funniestUsers: getFunnyRanking(laughEmojis),
        mostShockingUsers: getRanking(shockEmojis),
        mostLovedUsers: getRanking(loveEmojis),
        mostDislikedUsers: getRanking(dislikeEmojis),
        mostRandyUsers: getGivingRanking(randyEmojis), // Updated to use Giving Ranking
        mostThirstyUsers: getRanking(randyEmojis), // New: Received 🍆
    };
}

export interface User {
    id: string;
    name: string;
    fromId?: string;
}

export interface IndividualStatsData {
    totalMessagesSent: number;
    mostPopularDay: string;
    totalReactionsSent: number;
    reactedToMost: {
        name: string;
        count: number;
        emoji: string;
    } | null;
    receivedMostReactionsFrom: {
        name: string;
        count: number;
        emoji: string;
    } | null;
    mostPopularMessage: {
        text: string | null;
        reactionCount: number;
        reactions: {
            emoji: string;
            sender: string;
        }[];
    } | null;
    uniqueReactions: string[];
    // Optional summary field for AI-generated text
    summary?: string; 
}

export async function getUsers(dbBuffer: ArrayBuffer): Promise<User[]> {
    try {
        log('Creating database from buffer...');
        const db = await createDatabaseFromBuffer(dbBuffer);
        const nameMap = new Map<string, string>();

        // Query to get user name mappings from conversations
        const nameMappingQuery = `
            SELECT id, serviceId, profileFullName, profileName
            FROM conversations
            WHERE type = 'private'
        `;
        const nameMappingResults = db.exec(nameMappingQuery);
        if (nameMappingResults[0]) {
            nameMappingResults[0].values.forEach(([id, serviceId, profileFullName, profileName]: [string, string, string, string]) => {
                const name = (profileFullName || profileName || '').trim();
                if (name) {
                    if (id) nameMap.set(id, name);
                    if (serviceId) nameMap.set(serviceId, name);
                }
            });
        }
        // Collect all unique user IDs from messages and reactions
        const messageSendersQuery = `SELECT DISTINCT sourceServiceId FROM messages WHERE sourceServiceId IS NOT NULL`;
        const messageSendersResult = db.exec(messageSendersQuery);
        const messageSenders = messageSendersResult[0]?.values.map(([id]: [string]) => id) || [];
        const reactionGiversQuery = `SELECT DISTINCT fromId FROM reactions WHERE fromId IS NOT NULL`;
        const reactionGiversResult = db.exec(reactionGiversQuery);
        const reactionGivers = reactionGiversResult[0]?.values.map(([id]: [string]) => id) || [];
        const reactionReceiversQuery = `SELECT DISTINCT targetAuthorAci FROM reactions WHERE targetAuthorAci IS NOT NULL`;
        const reactionReceiversResult = db.exec(reactionReceiversQuery);
        const reactionReceivers = reactionReceiversResult[0]?.values.map(([id]: [string]) => id) || [];
        // Only keep users whose ID appears in at least one of these tables
        const allUserIds = [...new Set([...messageSenders, ...reactionGivers, ...reactionReceivers])];
        // Build users from the conversations table, mapping id/serviceId to User.id/fromId
        const users: User[] = [];
        if (nameMappingResults[0]) {
            nameMappingResults[0].values.forEach(([id, serviceId, profileFullName, profileName]: [string, string, string, string]) => {
                const name = (profileFullName || profileName || '').trim() || serviceId || id;
                // Only include if serviceId or id is in allUserIds
                if (allUserIds.includes(serviceId) || allUserIds.includes(id)) {
                    users.push({
                        id: serviceId,
                        fromId: id,
                        name
                    });
                }
            });
        }
        // Add any users from allUserIds not already included by serviceId
        allUserIds.forEach(uid => {
            if (!users.some(u => u.id === uid)) {
                users.push({
                    id: uid,
                    fromId: undefined,
                    name: nameMap.get(uid) || uid
                });
            }
        });
        // Deduplicate users by name, keeping the first occurrence
        const uniqueUsersByName = new Map<string, User>();
        for (const user of users) {
            if (!uniqueUsersByName.has(user.name)) {
                uniqueUsersByName.set(user.name, user);
            }
        }
        return Array.from(uniqueUsersByName.values())
            .sort((a, b) => a.name.localeCompare(b.name));
    } catch (error) {
        console.error('Error getting users:', error);
        throw new Error('Failed to get users from the database.');
    }
}

export async function getIndividualStats(
    dbBuffer: ArrayBuffer,
    userId: string,
    options?: {
        conversationIds?: string[];
        dateRange?: { startMs?: number; endMs?: number };
    }
): Promise<IndividualStatsData> {
    log('getIndividualStats: called with userId', userId);
    if (!userId) {
        log('getIndividualStats: No userId provided');
        throw new Error('User ID is required to get individual stats.');
    }

    try {
        log('getIndividualStats: creating database from buffer');
        const db = await createDatabaseFromBuffer(dbBuffer);
        const execAndLog = (sql: string) => {
            try {
                return db.exec(sql);
            } catch (err) {
                console.error('[Database] getIndividualStats SQL execution failed', { sql, err });
                if (shouldDebugDb) {
                    try {
                        const pragma = db.exec('PRAGMA table_info(messages)');
                        const messageCols = (pragma?.[0]?.values || []).map((row: any[]) => row?.[1]).filter(Boolean);
                        console.error('[Database] messages table columns (PRAGMA table_info)', messageCols);
                    } catch (pragmaErr) {
                        console.error('[Database] Failed to read PRAGMA table_info(messages)', pragmaErr);
                    }
                }
                throw err;
            }
        };

        // Detect which timestamp column exists in the messages table
        const detectMessagesTimestampColumn = (): string => {
            try {
                const pragmaResult = execAndLog('PRAGMA table_info(messages)');
                const columns = new Set<string>();
                pragmaResult?.[0]?.values?.forEach((row: any[]) => {
                    if (row?.[1] && typeof row[1] === 'string') {
                        columns.add(row[1]);
                    }
                });
                if (columns.has('sent_at')) return 'sent_at';
                if (columns.has('date_sent')) return 'date_sent';
                if (columns.has('received_at')) return 'received_at';
                return 'sent_at'; // fallback
            } catch (e) {
                log('Failed to detect timestamp column in getIndividualStats, using sent_at as fallback', e);
                return 'sent_at';
            }
        };

        const msgTimestampCol = detectMessagesTimestampColumn();
        log('getIndividualStats: Detected messages timestamp column:', msgTimestampCol);
        if (shouldDebugDb) {
            try {
                const pragma = execAndLog('PRAGMA table_info(messages)');
                const messageCols = (pragma?.[0]?.values || []).map((row: any[]) => row?.[1]).filter(Boolean);
                log('getIndividualStats: messages table columns (PRAGMA table_info):', messageCols);
            } catch {
                // ignore
            }
        }

        const getIdsQuery = `SELECT id, serviceId FROM conversations WHERE id = '${userId}' OR serviceId = '${userId}' LIMIT 1`;
        log('getIndividualStats: getIdsQuery', getIdsQuery);
        const getIdsResult = execAndLog(getIdsQuery);

        log('getIndividualStats: getIdsResult', getIdsResult);
        if (!getIdsResult[0] || !getIdsResult[0].values[0]) {
            log(`getIndividualStats: User not found in conversations table for userId=${userId}`);
            return {
                totalMessagesSent: 0,
                mostPopularDay: '',
                totalReactionsSent: 0,
                reactedToMost: null,
                receivedMostReactionsFrom: null,
                mostPopularMessage: null,
                uniqueReactions: []
            };
        }
        const userUUID = getIdsResult[0].values[0][0] as string;
        const userServiceId = getIdsResult[0].values[0][1] as string;
        log('getIndividualStats: userUUID', userUUID, 'userServiceId', userServiceId);

        const conversationIds = options?.conversationIds;
        const dateRange = options?.dateRange;

        const inClause = (ids: string[]) => ids.map(id => `'${id}'`).join(',');
        const conversationClause = (aliasOrTable = '') => {
            if (!conversationIds || conversationIds.length === 0) return '';
            const prefix = aliasOrTable ? `${aliasOrTable}.` : '';
            return ` AND ${prefix}conversationId IN (${inClause(conversationIds)})`;
        };
        const dateClauseFor = (aliasOrTable = '', column: string) => {
            if (!dateRange || (!dateRange.startMs && !dateRange.endMs)) return '';
            const prefix = aliasOrTable ? `${aliasOrTable}.` : '';
            const clauses: string[] = [];
            if (dateRange.startMs) clauses.push(`${prefix}${column} >= ${dateRange.startMs}`);
            if (dateRange.endMs) clauses.push(`${prefix}${column} <= ${dateRange.endMs}`);
            return clauses.length ? ` AND ${clauses.join(' AND ')}` : '';
        };

        const totalMessagesQuery = `SELECT COUNT(*) FROM messages WHERE sourceServiceId = '${userServiceId}'${conversationClause('messages')}${dateClauseFor('messages', msgTimestampCol)}`;
        log('getIndividualStats: totalMessagesQuery', totalMessagesQuery);
        const totalMessagesResult = execAndLog(totalMessagesQuery);

        log('getIndividualStats: totalMessagesResult', totalMessagesResult);
        const totalMessagesSent = totalMessagesResult[0]?.values[0]?.[0] as number || 0;

        const allTimestampsQuery = `SELECT ${msgTimestampCol} FROM messages WHERE sourceServiceId = '${userServiceId}'${conversationClause('messages')}${dateClauseFor('messages', msgTimestampCol)}`;
        log('getIndividualStats: allTimestampsQuery', allTimestampsQuery);
        const timestampsResult = execAndLog(allTimestampsQuery);

        log('getIndividualStats: timestampsResult', timestampsResult);
        let mostPopularDay = 'N/A';

        if (timestampsResult[0]?.values.length > 0) {
            const dayCounts = Array(7).fill(0); 
            timestampsResult[0].values.forEach((row: any[]) => {
                const ts = row[0] as number;
                const date = new Date(ts);
                dayCounts[date.getDay()]++;
            });
            const maxCount = Math.max(...dayCounts);
            const popularDayIndex = dayCounts.indexOf(maxCount);
            const dayMap = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
            mostPopularDay = dayMap[popularDayIndex];
        }
        log('getIndividualStats: mostPopularDay', mostPopularDay);

        const totalReactionsQuery = `SELECT COUNT(*) FROM reactions WHERE fromId = '${userUUID}'${conversationClause('reactions')}${dateClauseFor('reactions', 'messageReceivedAt')}`;
        log('getIndividualStats: totalReactionsQuery', totalReactionsQuery);
        const totalReactionsResult = execAndLog(totalReactionsQuery);

        log('getIndividualStats: totalReactionsResult', totalReactionsResult);
        const totalReactionsSent = totalReactionsResult[0]?.values[0]?.[0] as number || 0;

        const reactedToMostQuery = `
            SELECT r.targetAuthorAci, c.profileFullName, COUNT(*) as count
            FROM reactions r
            JOIN conversations c ON r.targetAuthorAci = c.serviceId
            WHERE r.fromId = '${userUUID}'
            ${conversationIds && conversationIds.length ? `AND r.conversationId IN (${inClause(conversationIds)})` : ''}
            ${dateRange && (dateRange.startMs || dateRange.endMs) ? `AND ${(dateRange.startMs ? `r.messageReceivedAt >= ${dateRange.startMs}` : '')}${(dateRange.startMs && dateRange.endMs) ? ' AND ' : ''}${(dateRange.endMs ? `r.messageReceivedAt <= ${dateRange.endMs}` : '')}` : ''}
            GROUP BY r.targetAuthorAci, c.profileFullName
            ORDER BY count DESC
            LIMIT 1;
        `;

        log('getIndividualStats: reactedToMostQuery', reactedToMostQuery);
        const reactedToMostResult = execAndLog(reactedToMostQuery);

        log('getIndividualStats: reactedToMostResult', reactedToMostResult);
        let reactedToMost = null;
        if (reactedToMostResult[0]?.values[0]) {
            const targetSvcId = reactedToMostResult[0].values[0][0] as string;
            const name = reactedToMostResult[0].values[0][1] as string;
            const count = reactedToMostResult[0].values[0][2] as number;

            const topEmojiQuery = `
                SELECT emoji, COUNT(*) as count
                FROM reactions
                WHERE fromId = '${userUUID}' AND targetAuthorAci = '${targetSvcId}'
                ${conversationClause('reactions')}${dateClauseFor('reactions', 'messageReceivedAt')}
                GROUP BY emoji
                ORDER BY count DESC
                LIMIT 1;
            `;

            log('getIndividualStats: topEmojiQuery (reactedToMost)', topEmojiQuery);
            const topEmojiResult = execAndLog(topEmojiQuery);

            log('getIndividualStats: topEmojiResult (reactedToMost)', topEmojiResult);
            const emoji = topEmojiResult[0]?.values[0]?.[0] as string || '??';
            reactedToMost = { name, count, emoji };
        }

        const receivedMostQuery = `
            SELECT r.fromId, c.profileFullName, COUNT(*) as count
            FROM reactions r
            JOIN conversations c ON r.fromId = c.id
            WHERE r.targetAuthorAci = '${userServiceId}'
            ${conversationIds && conversationIds.length ? `AND r.conversationId IN (${inClause(conversationIds)})` : ''}
            ${dateRange && (dateRange.startMs || dateRange.endMs) ? `AND ${(dateRange.startMs ? `r.messageReceivedAt >= ${dateRange.startMs}` : '')}${(dateRange.startMs && dateRange.endMs) ? ' AND ' : ''}${(dateRange.endMs ? `r.messageReceivedAt <= ${dateRange.endMs}` : '')}` : ''}
            GROUP BY r.fromId, c.profileFullName
            ORDER BY count DESC
            LIMIT 1;
        `;

        log('getIndividualStats: receivedMostQuery', receivedMostQuery);
        const receivedMostResult = execAndLog(receivedMostQuery);

        log('getIndividualStats: receivedMostResult', receivedMostResult);
        let receivedMostReactionsFrom = null;
        if (receivedMostResult[0]?.values[0]) {
            const fromId = receivedMostResult[0].values[0][0] as string;
            const name = receivedMostResult[0].values[0][1] as string;
            const count = receivedMostResult[0].values[0][2] as number;

            const topEmojiQuery = `
                SELECT emoji, COUNT(*) as count
                FROM reactions
                WHERE fromId = '${fromId}' AND targetAuthorAci = '${userServiceId}'
                ${conversationClause('reactions')}${dateClauseFor('reactions', 'messageReceivedAt')}
                GROUP BY emoji
                ORDER BY count DESC
                LIMIT 1;
            `;

            log('getIndividualStats: topEmojiQuery (receivedMost)', topEmojiQuery);
            const topEmojiResult = execAndLog(topEmojiQuery);

            log('getIndividualStats: topEmojiResult (receivedMost)', topEmojiResult);
            const emoji = topEmojiResult[0]?.values[0]?.[0] as string || '??';
            receivedMostReactionsFrom = { name, count, emoji };
        }

        const popularMessageQuery = `
            WITH numbered_reactions AS (
                SELECT
                    messageId,
                    ROW_NUMBER() OVER(PARTITION BY fromId, messageId ORDER BY messageReceivedAt DESC) as rn
                FROM reactions
                WHERE emoji IS NOT NULL AND emoji != ''
            )
            SELECT
                nr.messageId,
                m.body,
                COUNT(*) as reaction_count
            FROM numbered_reactions nr
            JOIN messages m ON nr.messageId = m.id
            WHERE nr.rn = 1
                AND m.sourceServiceId = '${userServiceId}'
                AND m.body IS NOT NULL AND m.body != ''
                ${conversationClause('m')}${dateClauseFor('m', msgTimestampCol)}
            GROUP BY nr.messageId, m.body
            ORDER BY reaction_count DESC
            LIMIT 1;
        `;

        log('getIndividualStats: popularMessageQuery', popularMessageQuery);
        const popularMessageResult = execAndLog(popularMessageQuery);

        log('getIndividualStats: popularMessageResult', popularMessageResult);
        let mostPopularMessage = null;
        if (popularMessageResult[0]?.values[0]) {
            const messageId = popularMessageResult[0].values[0][0] as string;
            const text = popularMessageResult[0].values[0][1] as string | null;
            const reactionCount = popularMessageResult[0].values[0][2] as number;

            const reactionsForMessageQuery = `
                WITH numbered_reactions AS (
                    SELECT
                        emoji,
                        fromId,
                        ROW_NUMBER() OVER(PARTITION BY fromId, messageId ORDER BY messageReceivedAt DESC) as rn
                    FROM reactions
                    WHERE messageId = '${messageId}' AND emoji IS NOT NULL AND emoji != ''
                )
                SELECT
                    nr.emoji,
                    c.profileFullName as sender_name
                FROM numbered_reactions nr
                JOIN conversations c ON nr.fromId = c.id
                WHERE nr.rn = 1;
            `;

            log('getIndividualStats: reactionsForMessageQuery', reactionsForMessageQuery);
            const reactionsForMessageResult = execAndLog(reactionsForMessageQuery);

            log('getIndividualStats: reactionsForMessageResult', reactionsForMessageResult);
            const reactions = reactionsForMessageResult[0] ? reactionsForMessageResult[0].values.map((row: any) => ({ emoji: row[0], sender: row[1] })) : [];
            mostPopularMessage = { text, reactionCount, reactions };
        }

        log('getIndividualStats: returning stats', {
            totalMessagesSent,
            mostPopularDay,
            reactedToMost,
            receivedMostReactionsFrom,
            mostPopularMessage
        });
        return {
            totalMessagesSent,
            mostPopularDay,
            totalReactionsSent,
            reactedToMost,
            receivedMostReactionsFrom,
            mostPopularMessage,
            uniqueReactions: (() => {
                const uniqueEmojiQuery = `SELECT DISTINCT emoji FROM reactions WHERE fromId = '${userUUID}'${conversationClause('reactions')}${dateClauseFor('reactions', 'messageReceivedAt')}`;
                const uniqueEmojiResult = execAndLog(uniqueEmojiQuery);
                return uniqueEmojiResult[0]?.values.map((row: any[]) => row[0]) || [];
            })()
        };
    } catch (error) {
        log(`Error getting stats for user ${userId}:`, error);
        throw new Error('Failed to load user stats. The database might be corrupted or the key is incorrect.');
    }
}

export async function loadIndividualStats(
    dbBuffer: ArrayBuffer,
    key: string | undefined,
    userId: string,
    onProgress?: ProgressCallback,
    options?: {
        conversationIds?: string[];
        dateRange?: { startMs?: number; endMs?: number };
    }
): Promise<IndividualStatsData> {

    const sqliteHeader = new Uint8Array([
        0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66, 0x6f, 0x72, 0x6d, 0x61, 0x74,
        0x20, 0x33, 0x00,
    ]);
    const fileHeader = new Uint8Array(dbBuffer.slice(0, 16));
    const isDecrypted = fileHeader.length === sqliteHeader.length &&
                       fileHeader.every((byte, i) => byte === sqliteHeader[i]);

    try {
        let decryptedBuffer = dbBuffer;
        
        if (!isDecrypted) {
            if (!key) {
                throw new Error('This database is encrypted. Please provide a key.');
            }
            if (onProgress) onProgress(0, 'Decrypting user stats...');
            decryptedBuffer = await decryptDatabase(dbBuffer, key, onProgress);
        }
        
        if (onProgress) onProgress(100, 'Loading user stats...');
        return getIndividualStats(decryptedBuffer, userId, options);
    } catch (error) {
        console.error('Error loading user stats:', error);
        if (onProgress) onProgress(100, 'Error loading user stats');
        throw new Error('Failed to load user stats. The database might be corrupted or the key is incorrect.');
    }
}

export async function loadUsers(
    dbBuffer: ArrayBuffer,
    key?: string,
    onProgress?: ProgressCallback
): Promise<User[]> {
    const sqliteHeader = new Uint8Array([
        0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66, 0x6f, 0x72, 0x6d, 0x61, 0x74,
        0x20, 0x33, 0x00,
    ]);
    const fileHeader = new Uint8Array(dbBuffer.slice(0, 16));
    const isDecrypted = fileHeader.length === sqliteHeader.length &&
                       fileHeader.every((byte, i) => byte === sqliteHeader[i]);

    try {
        let decryptedBuffer = dbBuffer;

        if (!isDecrypted) {
            if (!key) {
                throw new Error('This database is encrypted. Please provide a key.');
            }
            if (onProgress) onProgress(0, 'Decrypting user data...');
            decryptedBuffer = await decryptDatabase(dbBuffer, key, onProgress);
        }

        if (onProgress) onProgress(90, 'Loading user data...');
        return getUsers(decryptedBuffer);
    } catch (error) {
        console.error('Error loading users:', error);
        if (onProgress) onProgress(100, 'Error loading users');
        throw new Error('Failed to load users. The database might be corrupted or the key is incorrect.');
    }
}

async function getConversationParticipantIds(
    dbBuffer: ArrayBuffer,
    conversationIds?: string[],
    dateRange?: { startMs?: number; endMs?: number }
): Promise<string[]> {
    const db = await createDatabaseFromBuffer(dbBuffer);
    const execAndLog = (sql: string) => {
        try {
            return db.exec(sql);
        } catch (err) {
            console.error('[Database] getConversationParticipantIds SQL execution failed', { sql, err });
            if (shouldDebugDb) {
                try {
                    const pragma = db.exec('PRAGMA table_info(messages)');
                    const messageCols = (pragma?.[0]?.values || []).map((row: any[]) => row?.[1]).filter(Boolean);
                    console.error('[Database] messages table columns (PRAGMA table_info)', messageCols);
                } catch (pragmaErr) {
                    console.error('[Database] Failed to read PRAGMA table_info(messages)', pragmaErr);
                }
            }
            throw err;
        }
    };

    // Detect which timestamp column exists in the messages table
    const detectMessagesTimestampColumn = (): string => {
        try {
            const pragmaResult = execAndLog('PRAGMA table_info(messages)');
            const columns = new Set<string>();
            pragmaResult?.[0]?.values?.forEach((row: any[]) => {
                if (row?.[1] && typeof row[1] === 'string') {
                    columns.add(row[1]);
                }
            });
            if (columns.has('sent_at')) return 'sent_at';
            if (columns.has('date_sent')) return 'date_sent';
            if (columns.has('received_at')) return 'received_at';
            return 'sent_at'; // fallback
        } catch (e) {
            return 'sent_at';
        }
    };

    const msgTimestampCol = detectMessagesTimestampColumn();

    const inClause = (ids: string[]) => ids.map(id => `'${id}'`).join(',');
    const conversationClause = (column = 'conversationId') => {
        if (!conversationIds || conversationIds.length === 0) return '';
        return ` AND ${column} IN (${inClause(conversationIds)})`;
    };

    const dateClauseFor = (column: string) => {
        if (!dateRange || (!dateRange.startMs && !dateRange.endMs)) return '';
        const clauses: string[] = [];
        if (dateRange.startMs) clauses.push(`${column} >= ${dateRange.startMs}`);
        if (dateRange.endMs) clauses.push(`${column} <= ${dateRange.endMs}`);
        return clauses.length ? ` AND ${clauses.join(' AND ')}` : '';
    };

    const ids = new Set<string>();

    const messageSql = `
        SELECT DISTINCT sourceServiceId
        FROM messages
        WHERE sourceServiceId IS NOT NULL
        ${conversationClause('conversationId')}
        ${dateClauseFor(msgTimestampCol)}
    `;
    const msgResults = execAndLog(messageSql);

    msgResults?.[0]?.values?.forEach(([id]: any[]) => {
        if (typeof id === 'string' && id) ids.add(id);
    });

    const reactFromSql = `
        SELECT DISTINCT fromId
        FROM reactions
        WHERE fromId IS NOT NULL
        ${conversationClause('conversationId')}
        ${dateClauseFor('messageReceivedAt')}
    `;
    const reactFromResults = execAndLog(reactFromSql);

    reactFromResults?.[0]?.values?.forEach(([id]: any[]) => {
        if (typeof id === 'string' && id) ids.add(id);
    });

    const reactToSql = `
        SELECT DISTINCT targetAuthorAci
        FROM reactions
        WHERE targetAuthorAci IS NOT NULL
        ${conversationClause('conversationId')}
        ${dateClauseFor('messageReceivedAt')}
    `;
    const reactToResults = execAndLog(reactToSql);

    reactToResults?.[0]?.values?.forEach(([id]: any[]) => {
        if (typeof id === 'string' && id) ids.add(id);
    });

    return Array.from(ids);
}

export async function loadConversationParticipantIds(
    dbBuffer: ArrayBuffer,
    key: string | undefined,
    conversationIds?: string[],
    dateRange?: { startMs?: number; endMs?: number },
    onProgress?: ProgressCallback
): Promise<string[]> {
    const sqliteHeader = new Uint8Array([
        0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66, 0x6f, 0x72, 0x6d, 0x61, 0x74,
        0x20, 0x33, 0x00,
    ]);
    const fileHeader = new Uint8Array(dbBuffer.slice(0, 16));
    const isDecrypted = fileHeader.length === sqliteHeader.length &&
                       fileHeader.every((byte, i) => byte === sqliteHeader[i]);

    try {
        let decryptedBuffer = dbBuffer;

        if (!isDecrypted) {
            if (!key) {
                throw new Error('This database is encrypted. Please provide a key.');
            }
            if (onProgress) onProgress(0, 'Decrypting participant data...');
            decryptedBuffer = await decryptDatabase(dbBuffer, key, onProgress);
        }

        if (onProgress) onProgress(90, 'Loading conversation participants...');
        return getConversationParticipantIds(decryptedBuffer, conversationIds, dateRange);
    } catch (error) {
        console.error('Error loading participants:', error);
        if (onProgress) onProgress(100, 'Error loading participants');
        throw new Error('Failed to load participants. The database might be corrupted or the key is incorrect.');
    }
}