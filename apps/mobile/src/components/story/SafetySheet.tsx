import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { Id, ReportReason, ReportTarget } from '@poker/protocol';
import { REPORT_REASONS } from '@poker/protocol';
import { Sheet } from '@/components/Sheet';
import { Banner, Button, Txt } from '@/components/ui';
import { errorText } from '@/lib/api';
import { people } from '@/lib/social';
import { notify } from '@/lib/store';
import { colors, radius, space } from '@/theme';

const REASON_LABEL: Record<ReportReason, string> = {
  spam: 'Spam',
  harassment: 'Bullying or harassment',
  hate: 'Hate speech',
  threat: 'Threats',
  sexual: 'Sexual content',
  cheating: 'Cheating or working together',
  scam: 'A scam, or asking for money',
  other: 'Something else',
};

export interface ReportSubject {
  kind: ReportTarget;
  id: Id;
  /** Whose story, message or account it is, so the sheet can offer to block them too. */
  user: { id: Id; displayName: string };
}

/**
 * Report a story, a message or a person: pick what is wrong and it goes to the people who run the
 * app. Nobody is told who reported them. The same sheet offers to block the person afterwards.
 */
export function ReportSheet(props: { subject: ReportSubject | null; onClose: () => void; onBlocked?: () => void }) {
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const subject = props.subject;
  const close = () => { setSent(false); setError(null); setBusy(null); props.onClose(); };
  const report = (reason: ReportReason) => {
    if (!subject || busy) return;
    setBusy(reason); setError(null);
    people.report({ kind: subject.kind, id: subject.id, reason })
      .then(() => setSent(true))
      .catch((e) => setError(errorText(e)))
      .finally(() => setBusy(null));
  };
  const block = () => {
    if (!subject) return;
    people.block(subject.user.id, true)
      .then(() => { notify(`${subject.user.displayName} is blocked.`); close(); props.onBlocked?.(); })
      .catch((e) => setError(errorText(e)));
  };
  return (
    <Sheet visible={subject !== null} title={sent ? 'Thanks for telling us' : 'What is wrong?'} onClose={close}>
      {error ? <Banner tone="negative" text={error} /> : null}
      {sent && subject ? (
        <View style={{ gap: space.md }}>
          <Txt tone="dim">We will look at it. {subject.user.displayName} is not told who reported them.</Txt>
          <Button testID="report-block" kind="danger" label={`Block ${subject.user.displayName} too`} onPress={block} />
          <Button testID="report-done" kind="secondary" label="Done" onPress={close} />
        </View>
      ) : (
        <View style={{ gap: space.xs }}>
          {REPORT_REASONS.map((reason) => (
            <Pressable key={reason} testID={`report-${reason}`} accessibilityRole="button" onPress={() => report(reason)}
              style={({ pressed }) => [styles.row, (pressed || busy === reason) && { backgroundColor: colors.surfaceRaised }]}>
              <Txt style={{ fontWeight: '600', flex: 1 }}>{REASON_LABEL[reason]}</Txt>
              <Txt tone="faint">›</Txt>
            </Pressable>
          ))}
        </View>
      )}
    </Sheet>
  );
}

/** A plain list of things to do about a person or a story, in a sheet. */
export function MenuSheet(props: { visible: boolean; title: string; onClose: () => void; items: { key: string; label: string; danger?: boolean; onPress: () => void }[] }) {
  return (
    <Sheet visible={props.visible} title={props.title} onClose={props.onClose}>
      <View style={{ gap: space.xs }}>
        {props.items.map((item) => (
          <Pressable key={item.key} testID={`menu-${item.key}`} accessibilityRole="button" onPress={item.onPress}
            style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceRaised }]}>
            <Txt tone={item.danger ? 'negative' : 'default'} style={{ fontWeight: '700' }}>{item.label}</Txt>
          </Pressable>
        ))}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: space.md, borderRadius: radius.md },
});
