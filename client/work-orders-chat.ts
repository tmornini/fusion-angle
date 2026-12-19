import type { ChatMessageEntity, Id } from '../shared/types.ts';
import type { HttpMessage } from
    '../shared/http-message/http-message.ts';
import { createSubscriptionChannel } from './channels.ts';
import type { RequestContext } from './request-context.ts';
import { organizationItem } from './request-context.ts';

// Domain face of one chat message: its body, who wrote it,
// and the message it was read from, which an edit or a
// delete latches.
export interface ChatMessage {
    readonly message: HttpMessage<ChatMessageEntity>;
    readonly id: Id;
    readonly text: string;
    readonly sentAt: string;
    readonly at: string;
    readonly writerId: Id;
}

const workOrderChatChanges = createSubscriptionChannel();

export function subscribeWorkOrderChatChanges(
    listener: () => void,
): () => void {
    return workOrderChatChanges.subscribe(listener);
}

export function notifyWorkOrderChatChanges(): void {
    workOrderChatChanges.notify();
}

export function toChatMessage(
    message: HttpMessage<ChatMessageEntity>,
): ChatMessage {
    const row = message.body().toValue();
    return {
        message,
        id: row.id,
        text: row.text,
        sentAt: row.sent_at,
        at: row.at,
        writerId: message.query('header.requester-identity-id')
            .toText(),
    };
}

function chatPath(ctx: RequestContext, workOrderId: Id): string {
    return organizationItem(ctx, 'work-orders', workOrderId)
        + '/chat/';
}

export async function getWorkOrderChat(
    ctx: RequestContext,
    workOrderId: Id,
): Promise<HttpMessage<ChatMessageEntity>[]> {
    return await ctx.GETCollection<ChatMessageEntity>(
        chatPath(ctx, workOrderId),
    );
}

// A send declares it creates, so a resend of the same id
// is refused rather than written twice; an edit latches
// the message the page holds.
export async function putWorkOrderChatMessage(
    ctx: RequestContext,
    workOrderId: Id,
    messageId: Id,
    body: { text: string; sent_at: string; at: string },
    latch: 'creates' | HttpMessage<ChatMessageEntity>,
): Promise<HttpMessage<ChatMessageEntity>> {
    const saved = await ctx.PUT<ChatMessageEntity>(
        chatPath(ctx, workOrderId) + messageId,
        body,
        latch === 'creates' ? 'creates' : [latch],
    );
    workOrderChatChanges.notify();
    return saved;
}

export async function deleteWorkOrderChatMessage(
    ctx: RequestContext,
    workOrderId: Id,
    held: HttpMessage<ChatMessageEntity>,
): Promise<HttpMessage> {
    const deleted = await ctx.DELETE(
        chatPath(ctx, workOrderId) + held.body().toValue().id,
        [held],
    );
    workOrderChatChanges.notify();
    return deleted;
}
