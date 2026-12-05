import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import { Button, EmptyState, Loading, Screen, useUI } from '../components/commerce';
import { ContentCover } from '../components/engagement-cover';
import { useCustomerSession } from '../lib/customer-auth';
import { engagementUuid, notificationDestination, useEngagementFeed } from '../lib/engagement';
import { HOME_PATH } from '../lib/shopping-routes';

export default function Journal() {
  const { article } = useLocalSearchParams<{ article?: string }>();
  const [selected, setSelected] = useState(article && engagementUuid.test(article) ? article : '');
  const router = useRouter();
  const customer = useCustomerSession();
  const viewer = customer.user?.id ?? null;
  const journal = useEngagementFeed(viewer, 'journal', customer.ready);
  const ui = useUI();
  const items = journal.data?.pages.flatMap(page => page.items) ?? [];
  const item = items.find(entry => entry.id === selected);
  const target = item ? notificationDestination(item) : null;
  return <Screen title="Fragrance Journal" subtitle="The Golden Rose guide to fragrance"
    refreshing={journal.isRefetching} onRefresh={() => { void journal.refetch(); }}>
    <Button secondary onPress={() => router.canGoBack() ? router.back() : router.replace(HOME_PATH)}>Back to shopping</Button>
    {journal.isPending ? <Loading /> : journal.isError ? <EmptyState title="Journal unavailable"
      description="Check your connection and try again." action="Retry" onPress={() => { void journal.refetch(); }} />
      : item ? <View style={ui.panel}>
        <Button secondary onPress={() => setSelected('')}>All articles</Button>
        <ContentCover path={item.cover} viewer={viewer} />
        <Text style={ui.small}>{item.topic}</Text><Text style={ui.sectionTitle}>{item.title}</Text>
        <Text style={ui.muted}>{item.body}</Text>
        {target?.kind === 'product' && <Button onPress={() => router.push({ pathname: '/shop/[product]', params: { product: target.id } })}>View related fragrance</Button>}
      </View> : <>
        {selected && <Text style={ui.muted}>This article is unavailable on the current page.</Text>}
        {!items.length && <Text style={ui.muted}>No articles have been published yet.</Text>}
        {items.map(entry => <View key={entry.id} style={ui.panel}>
          <Text style={ui.small}>{entry.topic}</Text><Text style={ui.sectionTitle}>{entry.title}</Text>
          <Button secondary onPress={() => setSelected(entry.id)}>Read article</Button>
        </View>)}
        {journal.hasNextPage && <Button secondary disabled={journal.isFetchingNextPage}
          onPress={() => { void journal.fetchNextPage(); }}>Load more articles</Button>}
      </>}
  </Screen>;
}
