import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { formatCents, type Me, type TableSummary } from '@poker/protocol';
import { Avatar, Button, Row, Txt } from '@/components/ui';
import { alpha } from '@/lib/colorMix';
import { spectator, seatIssue, type PublicTable } from '@/lib/lake';
import { useLiveTable } from '@/lib/liveTable';
import { seatsLabel, stakeLabel } from '@/lib/lobby';
import { useRunOut } from '@/lib/runOut';
import { useStore } from '@/lib/store';
import { colors } from '@/theme';
import { LiveFelt } from './LiveFelt';

export const glass = {
  backgroundColor: alpha(colors.surface, .96), borderWidth: 1, borderColor: alpha(colors.table.plateBorder,.55),
  borderRadius: 15, boxShadow: '0px 4px 12px ' + alpha(colors.table.plate, .24),
} as const;

export function SeatLink({ table, active }: { table: TableSummary; active: boolean }) {
  const view = useLiveTable(table.id, active);
  const turn = !!view?.me?.legal;
  return (
    <Pressable testID={'dock-' + table.id} accessibilityRole="button" accessibilityLabel={table.config.name + (turn ? ', your turn' : '') + ', back to my seat'}
      onPress={() => router.push(`/table/${table.id}`)} style={[glass, styles.dock, turn && { backgroundColor: colors.accent }]}>
      <Txt numberOfLines={1} variant="small" style={{ fontWeight: '800', color: turn ? colors.onAccent : colors.text }}>{table.config.name}</Txt>
      <Txt numberOfLines={1} variant="tiny" style={{ color: turn ? colors.onAccent : colors.accent }}>{turn ? 'Your turn →' : 'Back to seat →'}</Txt>
    </Pressable>
  );
}

const actionLabels = {
  fold: 'Folded', check: 'Checked', call: 'Called', bet: 'Bet', raise: 'Raised', allIn: 'All in',
  smallBlind: 'Small blind', bigBlind: 'Big blind', straddle: 'Straddle', ante: 'Ante',
};

function ActionLog({ data }: { data: PublicTable }) {
  const { hand } = data;
  return (
    <View testID="watch-players" style={[glass, { padding: 12, gap: 6 }]}>
      <Row between>
        <Txt variant="tiny" tone="dim">PLAYERS</Txt>
        <Txt variant="tiny" tone="dim">{hand ? hand.street.toUpperCase() + '  ·  POT ' + formatCents(hand.pot) : 'BETWEEN HANDS'}</Txt>
      </Row>
      {data.seats.filter((s) => s.user).map((seat) => {
        const p = hand?.seats.find((s) => s.seat === seat.seat);
        const turn = hand?.acting === seat.seat;
        const won = hand?.winners?.filter((w) => w.seat === seat.seat).reduce((sum, w) => sum + w.amount, 0);
        const action = won ? 'Won ' + formatCents(won) : seat.status === 'sittingOut' ? 'Sitting out'
          : !p?.inHand ? 'Waiting' : p.folded ? 'Folded' : p.allIn ? 'All in' : turn ? 'To act' :
          p.lastAction ? actionLabels[p.lastAction.type] : 'In hand';
        return (
          <Row key={seat.seat} gap={6}>
            {seat.user && <Avatar user={seat.user} size={21} />}
            <Txt variant="small" numberOfLines={1} tone={turn ? 'accent' : 'default'} style={{ flex: 1, fontWeight: '700' }}>{seat.user?.displayName}</Txt>
            <Txt variant="small" tone={turn ? 'accent' : 'dim'}>{action}{p?.bet && !p.folded && !turn && !hand?.winners ? ' ' + formatCents(p.bet) : ''}</Txt>
            <Txt variant="small" style={{ minWidth: 62, textAlign: 'right', fontWeight: '700' }}>{formatCents(seat.stack)}</Txt>
          </Row>
        );
      })}
    </View>
  );
}

interface Props {
  table: TableSummary; width: number; friends: Set<string>; me: Me; animate: boolean;
  showPrice: boolean; focused: boolean; onSelect: () => void; onClose: () => void; active: boolean; mine: boolean;
}

// Keep the same subscription and run-out clock while a miniature grows to fill
// the screen. No seat, join or betting command is issued while watching.
export function LakeGame({ table, width, friends, me, animate, showPrice, focused, onSelect, onClose, active, mine }: Props) {
  const connected = useStore((s) => s.connected);
  const timing = useStore((s) => s.config?.runOut);
  const raw = useLiveTable(table.id, active);
  const closed = useStore((s) => s.tables[table.id]?.status === 'closed');
  const live = active && connected && raw?.status === 'open' ? raw : undefined;
  const shown = useRunOut(live, timing);
  const data = shown ? spectator(shown) : null;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!active || raw) return;
    const timer = setTimeout(() => setSlow(true), 6000);
    return () => clearTimeout(timer);
  }, [active, raw]);
  const c = table.config;
  const open = data ? data.seats.filter((s) => s.status === 'empty').length : c.seats - table.seated;
  const seats = open ? open + ' open' : 'Full';
  const status = !connected ? 'Reconnecting…' : closed ? 'Closed' : !data ? (slow ? 'Preview unavailable' : 'Connecting…') : null;
  const name = c.name;
  const felt = <LiveFelt data={data} width={width} count={c.seats} omaha={c.game === 'PLO4'} large={focused} friends={friends} animate={animate} />;
  if (!focused) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={`Preview ${name}, ${c.game} ${stakeLabel(c)}, ${seats}`}
        testID={'lake-game-' + table.id} onPress={onSelect} style={({pressed}) => ({ alignItems: 'center', opacity: pressed ? .75 : 1 })}>
        {felt}
        <View style={[glass, styles.tag, { maxWidth: width }]}>
          <Txt center numberOfLines={1} variant="small" style={{ fontWeight: '800' }}>{name}</Txt>
          <Txt center variant="tiny" tone="dim">{status ?? (mine ? 'Your seat' : c.game + ' · ' + seats)}</Txt>
          {showPrice ? <Txt center variant="tiny" tone="accent">{stakeLabel(c)} · {formatCents(c.minBuyIn)}–{formatCents(c.maxBuyIn)}</Txt>
            : <Txt center variant="tiny" tone="accent">{data?.hand ? data.hand.street.toUpperCase() : 'Waiting'}</Txt>}
        </View>
      </Pressable>
    );
  }
  const issue = !mine && open ? seatIssue(me, c.minBuyIn) : null;
  const go = () => router.push(`/table/${table.id}`);
  const destination = issue?.route;
  const label = mine ? 'Back to seat' : !open || issue ? 'Watch' : 'Join table';
  const actor = data?.seats.find((s) => s.seat === data.hand?.acting)?.user;
  const state = status ?? (actor ? actor.displayName + ' to act' : data?.hand?.winners ? 'Hand complete' : data?.hand ? data.hand.street : 'Between hands');
  return (
    <View testID="lake-observe" style={{ paddingHorizontal: 12, paddingBottom: 20, gap: 9 }}>
      <Pressable accessibilityLabel="Return to the cove" onPress={onClose}>{felt}</Pressable>
      <View style={[glass, { padding: 13, gap: 8 }]}>
        <Row between>
          <Txt variant="h3" style={{ flex: 1 }}>{name}</Txt>
          <Txt variant="h3" tone="accent">{stakeLabel(c)}</Txt>
        </Row>
        <Row between wrap gap={4}>
          <Txt variant="small">{c.game} · {seatsLabel(c.seats)} · {seats}</Txt>
          <Txt variant="small">Buy-in {formatCents(c.minBuyIn)}–{formatCents(c.maxBuyIn)}</Txt>
        </Row>
        {destination && <Txt variant="small" testID="lake-activity" style={{ fontWeight: '700' }}>{state}</Txt>}
        {issue ? <Txt variant="small" tone="dim">{issue.text}</Txt> : null}
        <Row>
          {destination ? <Button small testID="lake-resolve" style={{ flex: 1 }} kind="secondary"
            label={destination === '/location' ? 'Location' : 'Wallet'} onPress={() => router.push(destination)} />
            : <Txt variant="small" testID="lake-activity" numberOfLines={2} style={{ flex: 1, fontWeight: '700' }}>{state}</Txt>}
          <Button small testID="lake-enter" label={label} disabled={closed || !connected || !data} icon="go" onPress={go} />
        </Row>
      </View>
      {data && <ActionLog data={data} />}
    </View>
  );
}

const styles = StyleSheet.create({
  tag: { paddingVertical: 5, paddingHorizontal: 10, alignSelf: 'center', marginTop: 5, borderRadius: 12 },
  dock: { flex: 1, alignItems: 'center', paddingHorizontal: 7, paddingVertical: 8, minHeight: 48 },
});
