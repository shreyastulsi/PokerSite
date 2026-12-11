import { useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { ChatMessage } from '@poker/protocol';
import { MAX_CHAT_LENGTH } from '@poker/protocol';
import { Avatar, Txt } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { send, subscribeChat } from '@/lib/socket';
import { setChat, useStore } from '@/lib/store';
import { colors, font, radius, space } from '@/theme';

const EMPTY: ChatMessage[] = [];
/** An @-mention: split() with one capture group puts mentions at the odd positions. */
const MENTION = /(@[A-Za-z0-9_]{3,20})/;

/** A chat channel: loads history over HTTP, then receives new messages over the socket. */
export function ChatPanel(props: { channel: string; compact?: boolean }) {
  const { channel } = props;
  const messages = useStore((s) => s.chat[channel] ?? EMPTY);
  const myId = useStore((s) => s.me?.user.id);
  const myUsername = useStore((s) => s.me?.user.username)?.toLowerCase();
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
          return (
            <Pressable onLongPress={() => setReplyTo(item)} accessibilityHint="Long press to reply" style={{ flexDirection: 'row', gap: space.sm }}>
              <Avatar user={item.from} size={props.compact ? 24 : 32} />
              <View style={{ flex: 1 }}>
                <Text style={[font.small, { color: item.from.id === myId ? colors.accent : colors.textDim, fontWeight: '700' }]}>
                  {item.from.displayName}
                  <Text style={{ color: colors.textFaint, fontWeight: '400' }}>  {new Date(item.sentAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</Text>
                </Text>
                {quoted ? (
                  <View style={styles.quote}><Txt variant="small" tone="dim" numberOfLines={2}>{quoted.from.displayName}: {quoted.text}</Txt></View>
                ) : null}
                <Txt selectable>
                  {item.text.split(MENTION).map((part, i) => (i % 2 === 1 ? (
                    <Text key={i} style={{ color: colors.mention, fontWeight: part.slice(1).toLowerCase() === myUsername ? '800' : '600' }}>{part}</Text>
                  ) : part))}
                </Txt>
              </View>
            </Pressable>
          );
        }}
      />
      {error ? <Txt variant="small" tone="negative" style={{ paddingHorizontal: space.md }}>{error}</Txt> : null}
      {replyTo ? (
        <Pressable onPress={() => setReplyTo(null)} style={styles.replying}>
          <Txt variant="small" tone="dim" numberOfLines={1}>Replying to {replyTo.from.displayName}: {replyTo.text}  ✕</Txt>
        </Pressable>
      ) : null}
      <View style={styles.composer}>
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
  quote: { borderLeftWidth: 3, borderLeftColor: colors.info, backgroundColor: colors.surfaceRaised, padding: space.sm, borderRadius: radius.sm, marginVertical: 2 },
  replying: { paddingHorizontal: space.md, paddingVertical: space.xs, backgroundColor: colors.surfaceRaised },
  composer: { flexDirection: 'row', gap: space.sm, padding: space.md, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  input: { flex: 1, minHeight: 44, borderRadius: radius.pill, backgroundColor: colors.surfaceRaised, color: colors.text, paddingHorizontal: space.lg, fontSize: 15 },
  sendButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
});
