import { GenesisShell } from '@/components/genesis/genesis-shell';

export default function GenesisLayout({ children }: { children: React.ReactNode }) {
  return <GenesisShell>{children}</GenesisShell>;
}
