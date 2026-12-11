import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import type { HandHistory, HandHistoryEvent } from '@poker/protocol';
import { GAME_LABEL, formatCents } from '@poker/protocol';
import { PlayingCard } from '@/components/PlayingCard';
import { Button, Card, Row, Section, Txt } from '@/components/ui';
import { colors, space } from '@/theme';

const VERB: Record<string, string> = {
  fold: 'folds', check: 'checks', call: 'calls', bet: 'bets', raise: 'raises to', allIn: 'is all in for',
  smallBlind: 'posts the small blind', bigBlind: 'posts the big blind', straddle: 'straddles', ante: 'antes',
};

function describe(e: HandHistoryEvent, name: (seat?: number) => string): string {
  switch (e.kind) {
    case 'post':
    case 'action': return `${name(e.seat)} ${VERB[e.action ?? ''] ?? e.action}${e.amount ? ` ${formatCents(e.amount)}` : ''}`;
    case 'deal': return 'Cards are dealt';
    case 'street': return `${(e.street ?? '').toUpperCase()}${e.board ? ` (board ${e.board + 1})` : ''}`;
    case 'runItTwice': return e.text ?? 'The board is run twice';
    case 'show': return `${name(e.seat)} shows${e.text ? `: ${e.text}` : ''}`;
    case 'muck': return `${name(e.seat)} mucks`;
    case 'award': return `${name(e.seat)} wins ${formatCents(e.amount ?? 0)}${e.text ? ` with ${e.text}` : ''}`;
    case 'return': return `${formatCents(e.amount ?? 0)} returned to ${name(e.seat)}`;
  }
}

/** Step-by-step replay of one hand. Shows only cards the viewer is allowed to see. */
export function HandReplay(props: { hand: HandHistory; footer?: React.ReactNode }) {
  const { hand } = props;
  const [step, setStep] = useState(hand.events.length);
  const [playing, setPlaying] = useState(false);
  const name = (seat?: number) => hand.players.find((p) => p.seat === seat)?.user.displayName ?? `Seat ${(seat ?? 0) + 1}`;

  useEffect(() => {
    if (!playing) return;
    if (step >= hand.events.length) { setPlaying(false); return; }
    const t = setTimeout(() => setStep((s) => s + 1), 900);
    return () => clearTimeout(t);
  }, [playing, step, hand.events.length]);

  // Rebuild the visible board from the street events up to the current step.
  const boards = useMemo(() => {
    const out: string[][] = [[]];
    // Cards already on the table when the players agreed to run it twice: both boards start with them.
    // A double-board bomb pot has no such moment, so its second board starts empty.
    let shared: string[] = [];
    for (const e of hand.events.slice(0, step)) {
      if (e.kind === 'runItTwice') shared = [...(out[0] ?? [])];
      if (e.kind === 'street' && e.cards) {
        const b = e.board ?? 0;
        while (out.length <= b) out.push([...shared]);
        out[b] = [...(out[b] ?? []), ...e.cards];
      }
    }
    return out;
  }, [hand.events, step]);

  return (
    <View>
      <Card>
        <Txt variant="h3">{hand.tableName} · Hand #{hand.handNumber}</Txt>
        <Txt variant="small" tone="dim">
          {GAME_LABEL[hand.game]} · {formatCents(hand.stakes.smallBlind)}/{formatCents(hand.stakes.bigBlind)} · {new Date(hand.playedAt).toLocaleString()}
        </Txt>
        {boards.map((b, i) => (
          <Row key={i} gap={4} style={{ marginTop: space.md, minHeight: 60 }}>
            {b.length === 0 ? <Txt tone="faint">No board yet</Txt> : b.map((c) => <PlayingCard key={c} card={c} width={40} />)}
          </Row>
        ))}
        <Row style={{ marginTop: space.md }}>
          <Button small kind="secondary" label="⏮" onPress={() => { setPlaying(false); setStep(0); }} />
          <Button small kind="secondary" label="◀" onPress={() => { setPlaying(false); setStep(Math.max(0, step - 1)); }} />
          <Button small testID="replay-play" label={playing ? 'Pause' : 'Play'} onPress={() => { if (step >= hand.events.length) setStep(0); setPlaying(!playing); }} style={{ flex: 1 }} />
          <Button small kind="secondary" label="▶" onPress={() => { setPlaying(false); setStep(Math.min(hand.events.length, step + 1)); }} />
          <Button small kind="secondary" label="⏭" onPress={() => { setPlaying(false); setStep(hand.events.length); }} />
        </Row>
      </Card>

      <Section title="Players">
        {hand.players.map((p) => (
          <Row key={p.seat} between style={{ paddingVertical: space.xs }}>
            <Row style={{ flex: 1 }}>
              <Txt numberOfLines={1} style={{ flexShrink: 1 }}>{p.user.displayName}{p.seat === hand.buttonSeat ? ' (button)' : ''}</Txt>
              <Row gap={2}>{(p.cards ?? []).map((c) => <PlayingCard key={c} card={c} width={22} />)}</Row>
            </Row>
            <Txt tone={p.net > 0 ? 'positive' : p.net < 0 ? 'negative' : 'dim'} style={{ fontWeight: '700' }}>{formatCents(p.net, { sign: true })}</Txt>
          </Row>
        ))}
      </Section>

      <Section title="Action">
        {hand.events.slice(0, step).map((e, i) => (
          <Txt key={i} variant="small" tone={e.kind === 'street' ? 'accent' : e.kind === 'award' ? 'positive' : 'dim'}
            style={{ paddingVertical: 2, fontWeight: e.kind === 'street' ? '700' : '400' }}>
            {describe(e, name)}{e.kind === 'street' && e.cards ? `  ${e.cards.join(' ')}` : ''}
          </Txt>
        ))}
        {step === 0 ? <Txt tone="faint">Press play to step through the hand.</Txt> : null}
      </Section>

      <Section title="Shuffle record">
        <Txt variant="small" tone="dim" selectable>Commitment published before the deal: {hand.fairness.deckCommitment}</Txt>
        {hand.fairness.deckReveal ? <Txt variant="small" tone="dim" selectable style={{ marginTop: space.xs, color: colors.textFaint }}>Reveal: {hand.fairness.deckReveal}</Txt> : null}
      </Section>
      {props.footer}
    </View>
  );
}
