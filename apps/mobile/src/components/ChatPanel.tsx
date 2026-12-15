import { useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { ChatMessage } from '@poker/protocol';
import { MAX_CHAT_LENGTH, handShareToken } from '@poker/protocol';
import { SharedHandCard } from '@/components/HandCard';
import { Icon } from '@/components/Icons';
import { Person } from '@/components/Person';
import { router } from 'expo-router';
import { Avatar, Txt } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { lookOf } from '@/lib/look';
import { send, subscribeChat } from '@/lib/socket';
import { previewText } from '@/lib/inbox';
import { STICKERS, stickerOf, stickerText } from '@/lib/stickers';
import { setChat, useStore } from '@/lib/store';
import { colors, font, radius, space } from '@/theme';

const EMPTY: ChatMessage[] = [];
/** In a conversation between two people, a story reply answers the other one's story. */
function storyOwner(channel: string, replierId: string): string | null {
  const [kind, a, b] = channel.split(':');
  if (kind !== 'dm' || !a || !b) return null;
  return a === replierId ? b : a;
}
/** An @-mention: split() with one capture group puts mentions at the odd positions. */
const MENTION = /(@[A-Za-z0-9_]{3,20})/;

/** A chat channel: loads history over HTTP, then receives new messages over the socket. */
const QUOTE_LABEL: Record<string, string> = { hand: 'A hand they posted', text: 'A post', poll: 'A poll', recap: 'A session recap', invite: 'An invite', live: 'Playing now' };
function quoteLabel(kind: string | null): string {
  return (kind && QUOTE_LABEL[kind]) || 'A story';
}

export function ChatPanel(props: { channel: string; compact?: boolean }) {
  const { channel } = props;
  const messages = useStore((s) => s.chat[channel] ?? EMPTY);
  const myId = useStore((s) => s.me?.user.id);
  const myUsername = useStore((s) => s.me?.user.username)?.toLowerCase();
  const me = useStore((s) => s.me?.user);
  const [tray, setTray] = useState(false);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = useRef<FlatList<ChatMessage>>(null);

  useEffect(() => {
    let alive = true;
    api<ChatMessage[]>('GET', `/chat/${encodeURIComponent(channel)}`)
      .then((history) => { if (alive) setChat(channel, history); })
      .catch((e) => { if (alive) setError(errorText(e)); });
    const unsubscribe = subscribeChat(channel);
    return () => { alive = false; unsubscribe(); };
  }, [channel]);

  useEffect(() => {
    if (messages.length > 0) setTimeout(() => list.current?.scrollToEnd({ animated: true }), 50);
  }, [messages.length]);

  const submit = () => {
    const body = text.trim();
    if (!body) return;
    setText(''); setError(null);
    send({ type: 'chat.send', channel, text: body, replyTo: replyTo?.id })
      .then(() => setReplyTo(null))
      .catch((e) => { setError(errorText(e)); setText(body); });
  };

  const sendSticker = (code: string) => {
    setError(null); setTray(false);
    send({ type: 'chat.send', channel, text: stickerText(code), replyTo: replyTo?.id })
      .then(() => setReplyTo(null))
      .catch((e) => setError(errorText(e)));
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <FlatList
        ref={list}
        data={messages}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ padding: space.md, gap: space.md }}
        ListEmptyComponent={<Txt tone="dim" center style={{ padding: space.xl }}>No messages yet. Say hello.</Txt>}
        renderItem={({ item }) => {
          const quoted = item.replyTo ? messages.find((m) => m.id === item.replyTo) : null;
          const sticker = stickerOf(item.text);
          const handToken = handShareToken(item.text);
          return (
            <Pressable onLongPress={() => setReplyTo(item)} accessibilityHint="Long press to reply" style={{ flexDirection: 'row', gap: space.sm }}>
              <Avatar user={item.from} size={props.compact ? 24 : 32} />
              <View style={{ flex: 1 }}>
                <Text style={[font.small, { color: item.from.id === myId ? colors.accent : colors.textDim, fontWeight: '700' }]}>
                  {item.from.displayName}
                  <Text style={{ color: colors.textFaint, fontWeight: '400' }}>  {new Date(item.sentAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</Text>
                </Text>
                {item.story ? (
                  // An answer to a story: what it was about. While the story is still up, tapping opens it.
                  <Pressable testID={`story-quote-${item.id}`} accessibilityRole="button" disabled={item.story.ended}
                    accessibilityLabel={item.story.ended ? 'A story that has ended' : 'Open the story this answers'}
                    onPress={() => { const owner = storyOwner(channel, item.from.id); if (owner) router.push(`/story/${owner}?item=${item.story!.id}`); }} style={styles.storyQuote}>
                    <Txt variant="tiny" tone="accent" style={{ fontWeight: '800' }}>{item.from.id === myId ? 'YOU ANSWERED A STORY' : 'ANSWERED YOUR STORY'}</Txt>
                    <Txt variant="small" tone="dim" numberOfLines={2}>{item.story.ended ? 'That story has ended.' : item.story.preview || quoteLabel(item.story.kind)}</Txt>
                  </Pressable>
                ) : null}
                {quoted ? (
                  <View style={styles.quote}><Txt variant="small" tone="dim" numberOfLines={2}>{quoted.from.displayName}: {previewText(quoted.text)}</Txt></View>
                ) : null}
                {handToken ? (
                  // A shared hand: the cards, the board and the result. Tap to watch it play out.
                  <View style={styles.hand}><SharedHandCard token={handToken} /></View>
                ) : sticker ? (
                  // A sticker: the sender's own avatar pulling the face, with its caption.
                  <View style={styles.sticker} accessibilityLabel={`Sticker: ${sticker.caption}`}>
                    <Person look={lookOf(item.from)} size={props.compact ? 72 : 96} expression={sticker.face} />
                    <View style={styles.caption}><Text style={styles.captionText}>{sticker.caption}</Text></View>
                  </View>
                ) : (
                  <Txt selectable>
                    {item.text.split(MENTION).map((part, i) => (i % 2 === 1 ? (
                      <Text key={i} style={{ color: colors.mention, fontWeight: part.slice(1).toLowerCase() === myUsername ? '800' : '600' }}>{part}</Text>
                    ) : part))}
                  </Txt>
                )}
              </View>
            </Pressable>
          );
        }}
      />
      {error ? <Txt variant="small" tone="negative" style={{ paddingHorizontal: space.md }}>{error}</Txt> : null}
      {replyTo ? (
        <Pressable onPress={() => setReplyTo(null)} style={styles.replying}>
          <Txt variant="small" tone="dim" numberOfLines={1}>Replying to {replyTo.from.displayName}: {previewText(replyTo.text)}  ✕</Txt>
        </Pressable>
      ) : null}
      {tray && me ? (
        <View style={styles.tray} testID="sticker-tray">
          {STICKERS.map((s) => (
            <Pressable key={s.code} testID={`sticker-${s.code}`} accessibilityRole="button" accessibilityLabel={`Send sticker: ${s.caption}`} onPress={() => sendSticker(s.code)}
              style={({ pressed }) => [styles.trayItem, pressed && { backgroundColor: colors.surfaceRaised }]}>
              <Person look={lookOf(me)} size={58} expression={s.face} />
              <Txt variant="tiny" tone="dim" numberOfLines={1}>{s.caption}</Txt>
            </Pressable>
          ))}
        </View>
      ) : null}
      <View style={styles.composer}>
        <Pressable testID="chat-stickers" accessibilityRole="button" accessibilityLabel="Stickers" accessibilityState={{ expanded: tray }} onPress={() => setTray((open) => !open)}
          style={[styles.stickerButton, tray && { borderColor: colors.accent }]}>
          <Icon name="smile" color={tray ? colors.accent : colors.text} size={22} />
        </Pressable>
        <TextInput
          testID="chat-input" accessibilityLabel="Message" value={text} onChangeText={setText}
          placeholder="Message" placeholderTextColor={colors.textFaint} maxLength={MAX_CHAT_LENGTH}
          onSubmitEditing={submit} returnKeyType="send" style={styles.input} />
        <Pressable testID="chat-send" accessibilityRole="button" accessibilityLabel="Send" onPress={submit} style={styles.sendButton}>
          <Text style={{ color: colors.onAccent, fontWeight: '800' }}>↑</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  storyQuote: { borderLeftWidth: 3, borderLeftColor: colors.accent, backgroundColor: colors.surfaceRaised, paddingVertical: space.xs, paddingHorizontal: space.sm, borderRadius: radius.sm, marginVertical: 2 },
  quote: { borderLeftWidth: 3, borderLeftColor: colors.info, backgroundColor: colors.surfaceRaised, padding: space.sm, borderRadius: radius.sm, marginVertical: 2 },
  hand: { marginTop: 4, maxWidth: 320 },
  sticker: { alignItems: 'flex-start', marginTop: 2 },
  caption: { marginTop: -8, marginLeft: 6, backgroundColor: colors.accent, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 3 },
  captionText: { color: colors.onAccent, fontWeight: '800', fontSize: 12 },
  tray: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 2, padding: space.sm, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  trayItem: { width: 78, alignItems: 'center', paddingVertical: 4, borderRadius: radius.md },
  stickerButton: { width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  replying: { paddingHorizontal: space.md, paddingVertical: space.xs, backgroundColor: colors.surfaceRaised },
  composer: { flexDirection: 'row', gap: space.sm, padding: space.md, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  input: { flex: 1, minWidth: 0, minHeight: 44, borderRadius: radius.pill, backgroundColor: colors.surfaceRaised, color: colors.text, paddingHorizontal: space.lg, fontSize: 15 },
  sendButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
});
