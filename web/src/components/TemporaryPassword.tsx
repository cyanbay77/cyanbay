import { Alert, Button, Code, CopyButton, Group, Modal, Stack, Text } from '@mantine/core';
import { dateLabel } from '../format';
import { Actions } from './ui';

export interface TempPassword { name: string; phone: string; temporaryPassword: string; temporaryUntil: string }

/** Shows a customer's temporary password once. The server keeps only a hash, so it cannot be shown again. */
export default function TemporaryPassword({ t, onClose }: { t: TempPassword; onClose: () => void }) {
  const message = `Cyan Bay app sign-in\nMobile: ${t.phone}\nTemporary password: ${t.temporaryPassword}\nYou choose your own password when you sign in.`;
  return (
    <Modal opened onClose={onClose} title={'Temporary password for ' + t.name} closeOnClickOutside={false} closeOnEscape={false}>
      <Stack>
        <Group justify="space-between"><Text size="sm">Mobile</Text><Text fw={600}>{t.phone}</Text></Group>
        <Group justify="space-between"><Text size="sm">Temporary password</Text><Code fz="xl" fw={700}>{t.temporaryPassword}</Code></Group>
        <Alert color="orange" variant="light">Give it to the customer now. It is not shown again. It works until {dateLabel(t.temporaryUntil)}, and the customer chooses their own password at the first sign-in.</Alert>
        <Actions>
          <CopyButton value={t.temporaryPassword}>{({ copied, copy }) => <Button onClick={copy}>{copied ? 'Copied' : 'Copy password'}</Button>}</CopyButton>
          <CopyButton value={message}>{({ copied, copy }) => <Button variant="default" onClick={copy}>{copied ? 'Copied' : 'Copy message'}</Button>}</CopyButton>
          <Button variant="default" onClick={onClose}>Done</Button>
        </Actions>
      </Stack>
    </Modal>
  );
}
