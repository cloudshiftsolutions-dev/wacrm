import { Suspense } from 'react';
import { Orders } from '@/components/genesis/orders';

export default function Page() {
  // The filters live in the address, which is only known in the browser.
  return (
    <Suspense>
      <Orders />
    </Suspense>
  );
}
