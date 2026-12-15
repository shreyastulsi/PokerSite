import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { router } from 'expo-router';
import type { Friend, HandHistory, ShareHandResult } from '@poker/protocol';
import { MAX_SHARE_FRIENDS, MAX_STORY_CAPTION } from '@poker/protocol';
import { HandCard } from '@/components/HandCard';
import { Sheet } from '@/components/Sheet';
import { Banner, Bust, Button, Input, Row, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction } from '@/lib/hooks';
import { sortFriends } from '@/lib/lobby';
import { notify, useStore } from '@/lib/store';
import { colors, radius, space } from '@/theme';

/** A hand that only just ended may take a moment to reach the hand history, so ask a few times. */
async function loadHand(handId: string): Promise<HandHistory> {
  for (let attempt = 0; ; attempt += 1) {
    try { return await api<HandHistory>('GET', `/hands/${handId}`); }
    catch (e) {
      if (attempt >= 4) throw e;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

/**
 * Share a hand you played: tick the friends to send it to, switch on your story, or both, and
 * send. One tap on a friend, one on Send. What they see is your cards and any cards shown at the
 * table, the same as a hand shared by link.
 */
export function ShareHandSheet(props: { handId: string | null; onClose: () => void }) {
  const { handId } = props;
  const me = useStore((s) => s.me?.user);
  const [hand, setHand] = useState<HandHistory | null>(null);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [story, setStory] = useState(false);
  const [caption, setCaption] = useState('');
  const send = useAction();

  useEffect(() => {
    if (!handId) return;
    let alive = true;
    setHand(null); setPicked([]); setStory(false); setCaption(''); send.setError(null);
    loadHand(handId).then((h) => { if (alive) setHand(h); }).catch(() => { if (alive) send.setError('That hand is not in your history yet. Try again in a moment.'); });
    api<Friend[]>('GET', '/friends').then((list) => { if (alive) setFriends(sortFriends(list)); }).catch(() => undefined);
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handId]);

  const toggle = (id: string) => setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : list.length >= MAX_SHARE_FRIENDS ? list : [...list, id]));
  const nothing = picked.length === 0 && !story;
  const label = nothing ? 'Choose who sees it'
    : [picked.length > 0 ? `Send to ${picked.length} ${picked.length === 1 ? 'friend' : 'friends'}` : null, story ? (picked.length > 0 ? 'post to story' : 'Post to my story') : null].filter(Boolean).join(' and ');
  const submit = () => send.run(async () => {
    if (!handId) return;
    const result = await api<ShareHandResult>('POST', `/hands/${handId}/send`, { to: picked, story, caption: story ? caption : undefined });
    notify(result.story && result.sent > 0 ? 'Sent, and on your story.' : result.story ? 'On your story for 24 hours.' : `Sent to ${result.sent} ${result.sent === 1 ? 'friend' : 'friends'}.`);
    props.onClose();
  });

  return (
    <Sheet visible={handId !== null} title="Share hand" onClose={props.onClose}>
      {send.error ? <Banner tone="negative" text={send.error} /> : null}
      {hand ? <HandCard hand={hand} /> : <View style={styles.loading}><Txt variant="small" tone="dim" center>Loading the hand…</Txt></View>}

      <Pressable testID="share-story" accessibilityRole="switch" accessibilityState={{ checked: story }} onPress={() => setStory((on) => !on)} style={[styles.row, story && styles.rowOn]}>
        {me ? <Bust user={me} size={40} /> : null}
        <View style={{ flex: 1 }}>
          <Txt style={{ fontWeight: '700' }}>My story</Txt>
          <Txt variant="small" tone="dim">Friends can see it for 24 hours</Txt>
        </View>
        <Switch value={story} onValueChange={setStory} accessibilityLabel="Post to my story" trackColor={{ true: colors.accent, false: colors.border }} />
      </Pressable>
      {story ? <Input testID="share-caption" value={caption} onChangeText={setCaption} maxLength={MAX_STORY_CAPTION} placeholder="Say something about it (optional)" /> : null}

      {friends.length > 0 ? (
        <>
          <Txt variant="small" tone="dim" style={{ marginTop: space.md, marginBottom: space.xs }}>Send to friends</Txt>
          <View style={styles.friends}>
            {friends.map((f) => {
              const on = picked.includes(f.user.id);
              return (
                <Pressable key={f.user.id} testID={`share-to-${f.user.username}`} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
                  accessibilityLabel={f.user.displayName} onPress={() => toggle(f.user.id)} style={[styles.friend, on && styles.rowOn]}>
                  <Bust user={f.user} size={46} expression={on ? 'happy' : 'neutral'} />
                  <Txt variant="tiny" numberOfLines={1} style={{ maxWidth: 70, fontWeight: on ? '800' : '500' }}>{f.user.displayName}</Txt>
                  {on ? <View style={styles.tick}><Txt variant="tiny" style={{ color: colors.onAccent, fontWeight: '900' }}>✓</Txt></View> : null}
                </Pressable>
              );
            })}
          </View>
        </>
      ) : <Txt variant="small" tone="dim" style={{ marginTop: space.md }}>Add friends to send hands straight to them.</Txt>}

      <Row style={{ marginTop: space.lg }}>
        <Button testID="share-send" label={label} onPress={submit} busy={send.busy} disabled={nothing || !hand} style={{ flex: 1 }} />
      </Row>
      <Txt variant="tiny" tone="dim" center style={{ marginTop: space.sm }}>They see your cards and any cards shown at the table. Amounts are in big blinds.</Txt>
      <Pressable testID="share-more" accessibilityRole="button" onPress={() => { props.onClose(); if (handId) router.push(`/post?kind=hand&hand=${handId}`); }} style={{ alignSelf: 'center', paddingVertical: space.sm }}>
        <Txt variant="small" tone="accent" style={{ fontWeight: '700' }}>Dollars, hidden names, close friends…</Txt>
      </Pressable>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  loading: { minHeight: 132, justifyContent: 'center', backgroundColor: colors.surfaceRaised, borderRadius: radius.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.md, padding: space.sm, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.border },
  rowOn: { borderColor: colors.accent, backgroundColor: colors.surfaceRaised },
  friends: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  friend: { width: 78, alignItems: 'center', gap: 2, paddingVertical: space.sm, borderRadius: radius.md, borderWidth: 1.5, borderColor: 'transparent' },
  tick: { position: 'absolute', top: 4, right: 6, width: 18, height: 18, borderRadius: 9, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
});
