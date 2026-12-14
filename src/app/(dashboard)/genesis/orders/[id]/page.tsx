import { OrderDetail } from '@/components/genesis/order-detail';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <OrderDetail orderId={decodeURIComponent((await params).id)} />;
}
