import { Pressable, StyleSheet, View } from 'react-native';
import type { FriendTable, PublicUser, StoryBody } from '@poker/protocol';
import { GAME_LABEL } from '@poker/protocol';
import { StoryBackdrop } from '@/components/story/Backdrop';
import { Person } from '@/components/Person';
import { Button, Txt } from '@/components/ui';
import { lookOf, type Expression } from '@/lib/look';
import { stakeLabel } from '@/lib/lobby';
import { bigBlinds } from '@/lib/storyPlay';
import { colors, radius, space } from '@/theme';

type Body = Exclude<StoryBody, { kind: 'hand' }>;

/** What happens when somebody presses a button drawn on a story. Leave one out and its button is not drawn. */
export interface StoryCardActions {
  vote?: (option: 0 | 1) => void;
  openTable?: (table: FriendTable) => void;
  openGroup?: (group: NonNullable<Extract<StoryBody, { kind: 'invite' }>['group']>) => void;
}

const SKY: Record<Body['kind'], string> = { text: 'aurora', poll: 'dusk', recap: 'gold', invite: 'ice', live: 'deep' };
const FACE: Record<Body['kind'], Expression> = { text: 'happy', poll: 'think', recap: 'cool', invite: 'happy', live: 'happy' };

/** Short words get big letters; a full-length post still fits. */
function textSize(text: string): number {
  return text.length <= 28 ? 30 : text.length <= 60 ? 24 : text.length <= 90 ? 20 : 18;
}

/** Seats round a table as dots: filled for a player, hollow for an open seat. */
function SeatDots(props: { seats: number; seated: number }) {
  return (
    <View style={{ flexDirection: 'row', gap: 4 }} accessibilityLabel={`${props.seated} of ${props.seats} seats taken`}>
      {Array.from({ length: props.seats }, (_, i) => <View key={i} style={[styles.seat, i < props.seated && { backgroundColor: colors.accent, borderColor: colors.accent }]} />)}
    </View>
  );
}

function TableBubble(props: { table: FriendTable; live: boolean; onOpen?: () => void }) {
  const { table } = props;
  const full = table.seated >= table.seats;
  return (
    <View style={styles.bubble}>
      <Txt variant="tiny" tone={props.live ? 'positive' : 'accent'} center style={styles.kicker}>{props.live ? 'PLAYING NOW' : 'COME PLAY'}</Txt>
      <Txt variant="h2" center numberOfLines={2}>{table.name}</Txt>
      <Txt variant="small" tone="dim" center>{GAME_LABEL[table.game]} · {stakeLabel(table)} · {table.groupName}</Txt>
      <View style={{ alignItems: 'center', marginTop: space.sm }}><SeatDots seats={table.seats} seated={table.seated} /></View>
      {props.onOpen ? (
        <Button testID="story-join-table" icon="go" label={full ? 'Watch the table' : 'Take a seat'} onPress={props.onOpen} style={{ marginTop: space.md }} />
      ) : null}
    </View>
  );
}

/** One bar of a poll: the option, and once you have voted, how many chose it. */
function PollOption(props: { label: string; votes: [number, number] | null; mine: boolean; index: 0 | 1; closed: boolean; onVote?: () => void }) {
  const total = props.votes ? props.votes[0] + props.votes[1] : 0;
  const share = props.votes && total > 0 ? Math.round((props.votes[props.index] / total) * 100) : 0;
  const open = props.votes === null && !props.closed && !!props.onVote;
  return (
    <Pressable testID={`poll-option-${props.index}`} accessibilityRole="button" disabled={!open} onPress={props.onVote}
      accessibilityLabel={props.votes ? `${props.label}: ${share} percent${props.mine ? ', your vote' : ''}` : `Vote: ${props.label}`}
      style={({ pressed }) => [styles.option, props.mine && { borderColor: colors.accent }, pressed && { transform: [{ scale: 0.98 }] }]}>
      {props.votes ? <View style={[styles.optionFill, { width: `${share}%` }, props.mine && { backgroundColor: colors.button.glassPressed }]} /> : null}
      <Txt numberOfLines={1} style={{ flex: 1, fontWeight: '800' }}>{props.label}</Txt>
      {props.votes ? <Txt style={{ fontWeight: '800' }}>{share}%</Txt> : null}
    </Pressable>
  );
}

/**
 * A story that is not a hand, drawn full size: a short post, a poll, a session recap, an invite or
 * "I'm at this table". The poster's avatar stands on a sky and says it in a speech bubble; anything
 * you can do about it (vote, take a seat, join the group) is a button under them.
 */
export function StoryCard(props: { body: Body; user: PublicUser; width: number; height: number; caption?: string; actions?: StoryCardActions; sky?: string }) {
  const { body, user, actions } = props;
  const person = Math.max(0, Math.round(Math.min(props.width * 0.52, props.height * 0.34, 230)));
  return (
    <View style={{ width: props.width, height: props.height, borderRadius: radius.lg, overflow: 'hidden' }}>
      <StoryBackdrop look={props.sky ?? (body.kind === 'text' ? body.style : SKY[body.kind])} radius={radius.lg} />
      <View style={styles.column}>
        {body.kind === 'text' || body.kind === 'poll' ? (
          <View style={styles.bubble}>
            <Txt testID="story-text" center style={{ fontSize: textSize(body.text), lineHeight: Math.round(textSize(body.text) * 1.22), fontWeight: '800' }}>{body.text}</Txt>
          </View>
        ) : null}
        {body.kind === 'recap' ? (
          <View style={styles.bubble}>
            <Txt variant="tiny" tone="accent" center style={styles.kicker}>LAST {body.hours} {body.hours === 1 ? 'HOUR' : 'HOURS'} AT THE TABLES</Txt>
            <View style={styles.stats}>
              <View style={styles.stat}><Txt variant="h1" center>{body.hands}</Txt><Txt variant="tiny" tone="dim" center>HANDS</Txt></View>
              <View style={styles.rule} />
              <View style={styles.stat}><Txt variant="h1" center>{bigBlinds(body.biggestPotBb).replace(' BB', '')}</Txt><Txt variant="tiny" tone="dim" center>BB · TOP POT</Txt></View>
              {body.result ? (
                <>
                  <View style={styles.rule} />
                  <View style={styles.stat}>
                    <Txt variant="h1" center tone={body.result.netBb > 0 ? 'positive' : 'default'}>{body.result.netBb > 0 ? '▲' : body.result.netBb < 0 ? '▼' : ''}{bigBlinds(Math.abs(body.result.netBb)).replace(' BB', '')}</Txt>
                    <Txt variant="tiny" tone="dim" center>BB · {body.result.netBb >= 0 ? 'UP' : 'DOWN'}</Txt>
                  </View>
                </>
              ) : null}
            </View>
            {body.result && body.result.bestBb > 0 ? <Txt variant="small" tone="dim" center style={{ marginTop: space.sm }}>Best hand {bigBlinds(body.result.bestBb, { sign: true })}</Txt> : null}
          </View>
        ) : null}
        {body.kind === 'live' ? <TableBubble table={body.table} live onOpen={actions?.openTable ? () => actions.openTable!(body.table) : undefined} /> : null}
        {body.kind === 'invite' && body.table ? <TableBubble table={body.table} live={false} onOpen={actions?.openTable ? () => actions.openTable!(body.table!) : undefined} /> : null}
        {body.kind === 'invite' && body.group ? (
          <View style={styles.bubble}>
            <Txt variant="tiny" tone="accent" center style={styles.kicker}>JOIN MY GROUP</Txt>
            <Txt variant="h2" center numberOfLines={2}>{body.group.name}</Txt>
            <Txt variant="small" tone="dim" center>{body.group.memberCount} {body.group.memberCount === 1 ? 'member' : 'members'} · {body.group.privacy === 'private' ? 'Private' : 'Open'}</Txt>
            {actions?.openGroup ? (
              <Button testID="story-join-group" icon="group" label={body.group.member ? 'Open the group' : 'Join the group'} onPress={() => actions.openGroup!(body.group!)} style={{ marginTop: space.md }} />
            ) : null}
          </View>
        ) : null}
        {body.kind === 'invite' && !body.table && !body.group ? (
          <View style={styles.bubble}><Txt tone="dim" center>This invite is over.</Txt></View>
        ) : null}
        <View style={styles.tail} />
        <View pointerEvents="none" style={{ marginTop: -2 }}><Person look={lookOf(user)} size={person} expression={FACE[body.kind]} /></View>
        {props.caption ? <View style={styles.caption}><Txt center numberOfLines={3} style={{ fontWeight: '700', color: colors.onAccent }}>{props.caption}</Txt></View> : null}
        {body.kind === 'poll' ? (
          <View style={{ alignSelf: 'stretch', gap: space.sm, marginTop: space.md }}>
            {body.options.map((label, i) => (
              <PollOption key={i} label={label} index={i as 0 | 1} votes={body.votes} mine={body.myVote === i} closed={body.closed}
                onVote={actions?.vote ? () => actions.vote!(i as 0 | 1) : undefined} />
            ))}
            {body.votes ? <Txt variant="tiny" tone="dim" center>{body.votes[0] + body.votes[1]} {body.votes[0] + body.votes[1] === 1 ? 'vote' : 'votes'}{body.closed ? ' · closed' : ''}</Txt> : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  column: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg, paddingVertical: space.lg },
  bubble: { alignSelf: 'stretch', backgroundColor: colors.surface, borderRadius: 22, paddingVertical: space.lg, paddingHorizontal: space.lg, borderWidth: 1, borderColor: colors.border },
  tail: { width: 18, height: 18, backgroundColor: colors.surface, borderRightWidth: 1, borderBottomWidth: 1, borderColor: colors.border, transform: [{ rotate: '45deg' }], marginTop: -9 },
  kicker: { fontWeight: '800', letterSpacing: 1, marginBottom: 4 },
  stats: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: space.xs },
  stat: { flex: 1, alignItems: 'center' },
  rule: { width: 1, height: 34, backgroundColor: colors.border },
  seat: { width: 10, height: 10, borderRadius: 5, borderWidth: 1.5, borderColor: colors.textFaint },
  caption: { backgroundColor: colors.accent, borderRadius: radius.pill, paddingHorizontal: space.lg, paddingVertical: space.sm, marginTop: -space.sm, maxWidth: '92%' },
  option: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48, borderRadius: radius.pill, paddingHorizontal: space.lg, backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.border, overflow: 'hidden' },
  optionFill: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: colors.surfaceRaised },
});
