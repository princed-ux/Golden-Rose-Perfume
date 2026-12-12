import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  AppState,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  Image,
} from 'expo-image';

import * as Crypto from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';

import {
  Banknote,
  FileImage,
  MessageCircle,
  Sparkles,
} from 'lucide-react-native';

import {
  Button,
  Loading,
  useUI,
} from './commerce';

import {
  getCustomerClient,
} from '../lib/customer-auth';

import {
  acceptsEvidence,
  automatedOrderText,
  conversationDate,
  conversationMoney,
  createConversationTransport,
  parseAmount,
  receiptImage,
  stageLabels,
  todayLagos,
  type ReceiptImage,
} from '../lib/order-conversation';

import {
  useOrderConversation,
} from '../lib/use-order-conversation';

import {
  colors,
  usePalette,
  useThemedStyles,
} from '../theme/brand';

/* =====================================================
   GOLDEN ROSE — MOBILE CUSTOMER CONVERSATION

   - Persistent order-specific messages
   - Verified automatic order updates
   - Private payment evidence
   - Optional receipt images
   - Independent payment verification
   - Unread and read tracking
   - Safe retry identifiers
   - Seasonal appearance support
   - Phone and tablet layouts
===================================================== */

type Props = {
  viewer: string;
  reference: string;
  enabled?: boolean;
  onOrderDetails: () => void;
};

type ComposerMode =
  | 'message'
  | 'evidence';

const evidenceLabels = {
  submitted: 'Awaiting evidence review',
  reviewed: 'Evidence reviewed',
  clarification: 'Clarification requested',
};

function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : 'Golden Rose could not complete this operation.';
}

function useForeground() {
  const [foreground, setForeground] =
    useState(
      AppState.currentState === 'active',
    );

  useEffect(() => {
    const subscription =
      AppState.addEventListener(
        'change',
        state => {
          setForeground(
            state === 'active',
          );
        },
      );

    return () => {
      subscription.remove();
    };
  }, []);

  return foreground;
}

/* =====================================================
   ACCOUNT-SCOPED TRANSPORT
===================================================== */

function useRequest(viewer: string) {
  return useMemo(
    () =>
      createConversationTransport({
        url:
          process.env.EXPO_PUBLIC_SUPABASE_URL ??
          '',

        publishableKey:
          process.env
            .EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
          '',

        viewer,

        role: 'customer',

        session: async () => {
          const client =
            getCustomerClient();

          const { data, error } =
            await client.auth.getSession();

          if (
            error ||
            !data.session ||
            data.session.user.is_anonymous ||
            data.session.user.id !== viewer
          ) {
            return null;
          }

          return {
            userId:
              data.session.user.id,

            token:
              data.session.access_token,
          };
        },
      }),

    [viewer],
  );
}

export function MobileOrderConversation(
  props: Props,
) {
  return (
    <Conversation
      key={`${props.viewer}:${props.reference}`}
      {...props}
    />
  );
}

function Conversation({
  viewer,
  reference,
  enabled = true,
  onOrderDetails,
}: Props) {
  const ui = useUI();

  const palette = usePalette();

  const styles =
    useThemedStyles(baseStyles);

  const foreground =
    useForeground();

  const request =
    useRequest(viewer);

  const chat =
    useOrderConversation(
      request,
      reference,
      'customer',
      enabled && foreground,
    );

  const [mode, setMode] =
    useState<ComposerMode>(
      'message',
    );

  const [body, setBody] =
    useState('');

  const [paymentReference, setPaymentReference] =
    useState('');

  const [amount, setAmount] =
    useState('');

  const [transferDate, setTransferDate] =
    useState(todayLagos);

  const [photo, setPhoto] =
    useState<ReceiptImage | null>(null);

  const [receipt, setReceipt] =
    useState<{
      id: string;
      image: ReceiptImage;
    } | null>(null);

  const [picking, setPicking] =
    useState(false);

  const [notice, setNotice] =
    useState('');

  const [error, setError] =
    useState('');

  const mounted = useRef(true);

  const pickerLock = useRef(false);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  const thread = chat.thread;

  const evidenceAllowed =
    acceptsEvidence(thread);

  const disabled =
    !enabled ||
    !foreground ||
    !thread ||
    picking ||
    chat.busy ||
    Boolean(chat.pending);

  function resetComposer() {
    setBody('');
    setPaymentReference('');
    setAmount('');
    setTransferDate(todayLagos());
    setPhoto(null);
    setMode('message');
  }

  /* ===================================================
     SELECT PRIVATE RECEIPT IMAGE

     No media-library scanning or automatic uploads.
     Only the image explicitly selected by the customer
     is included in the evidence request.
  =================================================== */

  async function selectReceipt() {
    if (
      pickerLock.current ||
      disabled
    ) {
      return;
    }

    pickerLock.current = true;

    setPicking(true);
    setError('');

    try {
      const result =
        await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],

          allowsEditing: false,

          allowsMultipleSelection: false,

          quality: 0.65,

          base64: true,

          exif: false,
        });

      if (
        result.canceled ||
        !mounted.current
      ) {
        return;
      }

      const asset =
        result.assets[0];

      if (!asset?.base64) {
        throw new Error(
          'The selected receipt could not be read.',
        );
      }

      const image =
        receiptImage(
          asset.base64,
        );

      setPhoto(image);

    } catch (issue) {
      if (mounted.current) {
        setError(
          issue instanceof Error
            ? issue.message
            : 'Select a JPEG or PNG receipt of up to 1 MB.',
        );
      }

    } finally {
      pickerLock.current = false;

      if (mounted.current) {
        setPicking(false);
      }
    }
  }

  /* ===================================================
     SUBMIT MESSAGE OR PAYMENT EVIDENCE
  =================================================== */

  async function submit() {
    if (
      disabled ||
      !thread
    ) {
      return;
    }

    setError('');
    setNotice('');

    try {
      if (mode === 'evidence') {
        if (!evidenceAllowed) {
          throw new Error(
            'Payment evidence requires an outstanding invoice.',
          );
        }

        const referenceText =
          paymentReference.trim();

        if (
          referenceText.length < 3 ||
          referenceText.length > 100
        ) {
          throw new Error(
            'Enter the actual bank transfer reference.',
          );
        }

        const amountMinor =
          parseAmount(amount);

        if (
          amountMinor >
          (thread.balanceMinor ?? 0)
        ) {
          throw new Error(
            'The amount exceeds your current invoice balance.',
          );
        }

        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(
            transferDate,
          ) ||
          !Number.isFinite(
            Date.parse(
              transferDate,
            ),
          ) ||
          transferDate > todayLagos()
        ) {
          throw new Error(
            'Enter the transfer date in YYYY-MM-DD format.',
          );
        }

        const confirmed =
          await chat.submit(
            'evidence',

            Crypto.randomUUID(),

            {
              body:
                body.trim() ||
                'Bank transfer evidence submitted.',

              paymentReference:
                referenceText,

              amountMinor,

              transferDate,

              ...(photo
                ? {
                    receiptMime:
                      photo.mime,

                    receiptBase64:
                      photo.base64,
                  }
                : {}),
            },
          );

        if (
          confirmed &&
          mounted.current
        ) {
          resetComposer();

          setNotice(
            'Payment evidence submitted. Golden Rose will verify your actual transfer before updating the invoice.',
          );
        }

      } else {
        const message =
          body.trim();

        if (
          !message ||
          message.length > 1500
        ) {
          throw new Error(
            'Enter a message of up to 1,500 characters.',
          );
        }

        const confirmed =
          await chat.submit(
            'send',

            Crypto.randomUUID(),

            {
              body: message,
            },
          );

        if (
          confirmed &&
          mounted.current
        ) {
          resetComposer();

          setNotice(
            'Message sent.',
          );
        }
      }

    } catch (issue) {
      if (mounted.current) {
        setError(
          errorText(issue),
        );
      }
    }
  }

  /* ===================================================
     RETRY IDENTICAL SUBMISSION
  =================================================== */

  async function retrySubmission() {
    const action =
      chat.pending?.action;

    if (
      await chat.retry() &&
      mounted.current
    ) {
      resetComposer();

      setNotice(
        action === 'evidence'
          ? 'Payment evidence submitted for review.'
          : 'Message sent.',
      );
    }
  }

  /* ===================================================
     VIEW EXISTING PRIVATE RECEIPT
  =================================================== */

  async function viewReceipt(
    id: string,
  ) {
    if (
      receipt?.id === id
    ) {
      setReceipt(null);
      return;
    }

    const image =
      await chat.readReceipt(id);

    if (
      image &&
      mounted.current
    ) {
      setReceipt({
        id,
        image,
      });
    }
  }

  if (!enabled) {
    return null;
  }

  return (
    <View style={styles.container}>

      {/* CONVERSATION HEADER */}

      <View style={ui.panel}>

        <View style={styles.heading}>

          <MessageCircle
            size={25}
            color={palette.goldDark}
          />

          <View style={styles.identity}>

            <Text style={ui.sectionTitle}>
              Golden Rose Messages
            </Text>

            <Text style={ui.small}>
              {reference}
            </Text>

          </View>

        </View>

        <Text style={ui.muted}>
          Ask questions, receive order updates and
          submit payment evidence directly to
          Golden Rose.
        </Text>

        <Button
          secondary
          disabled={chat.busy}
          onPress={() => {
            void chat.refresh();
          }}
        >
          Refresh conversation
        </Button>

      </View>

      {/* CONNECTION STATE */}

      {chat.loadError ? (
        <View style={ui.panel}>

          <Text
            accessibilityLiveRegion="polite"
            style={ui.error}
          >
            {chat.loadError}
          </Text>

          <Button
            secondary
            onPress={() => {
              void chat.refresh();
            }}
          >
            Retry conversation
          </Button>

        </View>
      ) : !thread ? (
        <Loading />
      ) : null}

      {thread && foreground ? (
        <>

          {/* VERIFIED AUTOMATIC ASSISTANCE */}

          <View style={styles.automatic}>

            <View style={styles.heading}>

              <Sparkles
                size={24}
                color={palette.goldDark}
              />

              <View style={styles.identity}>

                <Text style={styles.strong}>
                  Automatic order assistant
                </Text>

                <Text style={ui.small}>
                  Verified order information
                </Text>

              </View>

            </View>

            <Text style={styles.strong}>
              {stageLabels[thread.stage]}
            </Text>

            <Text style={styles.body}>
              {automatedOrderText(thread)}
            </Text>

            {thread.balanceMinor !== null && (
              <View style={styles.balance}>

                <Text style={ui.small}>
                  Outstanding invoice balance
                </Text>

                <Text style={styles.amount}>
                  {conversationMoney(
                    thread.balanceMinor,
                  )}
                </Text>

              </View>
            )}

            <Button
              onPress={onOrderDetails}
            >
              Order details and payment
            </Button>

          </View>

          {/* PERSISTENT MESSAGE HISTORY */}

          <View style={styles.history}>

            <Text style={ui.sectionTitle}>
              Conversation
            </Text>

            {chat.hasOlder && (
              <Button
                secondary
                disabled={chat.busy}
                onPress={() => {
                  void chat.loadOlder();
                }}
              >
                Load earlier messages
              </Button>
            )}

            {chat.messages.length === 0 && (
              <View style={ui.panel}>

                <Text style={ui.muted}>
                  No messages yet. You can ask
                  Golden Rose a question about
                  this order below.
                </Text>

              </View>
            )}

            {chat.messages.map(message => {
              const own =
                message.sender === 'customer';

              return (
                <View
                  key={message.id}
                  style={[
                    styles.bubble,

                    own
                      ? styles.ownBubble
                      : styles.receivedBubble,
                  ]}
                >

                  <View style={styles.row}>

                    <Text style={styles.strong}>
                      {own
                        ? 'You'
                        : 'Golden Rose'}
                    </Text>

                    <Text style={ui.small}>
                      {conversationDate(
                        message.created_at,
                      )}
                    </Text>

                  </View>

                  <Text
                    selectable
                    style={styles.body}
                  >
                    {message.body}
                  </Text>

                  {message.kind ===
                    'payment_evidence' && (
                      <View style={styles.evidence}>

                        <View style={styles.heading}>

                          <Banknote
                            size={21}
                            color={palette.goldDark}
                          />

                          <Text style={styles.strong}>
                            Payment evidence
                          </Text>

                        </View>

                        <Text style={ui.small}>
                          Transfer reference
                        </Text>

                        <Text
                          selectable
                          style={styles.strong}
                        >
                          {message.payment_reference}
                        </Text>

                        <Text style={ui.small}>
                          Amount submitted
                        </Text>

                        <Text style={styles.amount}>
                          {conversationMoney(
                            message.amount_minor!,
                          )}
                        </Text>

                        <Text style={ui.small}>
                          Transfer date
                        </Text>

                        <Text style={styles.strong}>
                          {message.transfer_date}
                        </Text>

                        <Text style={styles.status}>
                          {
                            evidenceLabels[
                              message.evidence_state!
                            ]
                          }
                        </Text>

                        {message.has_receipt && (
                          <Button
                            secondary
                            disabled={chat.busy}
                            onPress={() => {
                              void viewReceipt(
                                message.id,
                              );
                            }}
                          >
                            {receipt?.id === message.id
                              ? 'Hide receipt image'
                              : 'View submitted receipt'}
                          </Button>
                        )}

                        {receipt?.id ===
                          message.id && (
                            <Image
                              source={{
                                uri:
                                  `data:${receipt.image.mime};base64,${receipt.image.base64}`,
                              }}

                              style={
                                styles.receiptImage
                              }

                              contentFit="contain"

                              cachePolicy="none"

                              accessibilityLabel="Submitted bank transfer receipt"
                            />
                          )}

                        <Text style={ui.small}>
                          Evidence is not proof of
                          verified settlement.
                          Your invoice changes only
                          after the store confirms
                          the transfer.
                        </Text>

                      </View>
                    )}

                  {own && (
                    <Text style={ui.small}>
                      {message.read_at
                        ? 'Read'
                        : 'Sent'}
                    </Text>
                  )}

                </View>
              );
            })}

          </View>

          {/* COMPOSER */}

          <View style={ui.panel}>

            <Text style={ui.sectionTitle}>
              {mode === 'evidence'
                ? 'Submit payment evidence'
                : 'Write a message'}
            </Text>

            <Button
              secondary={mode !== 'message'}
              disabled={
                chat.busy ||
                picking ||
                Boolean(chat.pending)
              }
              onPress={() =>
                setMode('message')
              }
            >
              Message Golden Rose
            </Button>

            {evidenceAllowed && (
              <Button
                secondary={
                  mode !== 'evidence'
                }
                disabled={disabled}
                onPress={() =>
                  setMode('evidence')
                }
              >
                Submit payment evidence
              </Button>
            )}

            {mode === 'evidence' && (
              <View style={styles.fields}>

                {!evidenceAllowed && (
                  <Text style={ui.error}>
                    This order no longer has an
                    outstanding payable invoice.
                  </Text>
                )}

                <Text style={styles.label}>
                  Bank transfer reference
                </Text>

                <TextInput
                  accessibilityLabel="Bank transfer reference"
                  style={styles.input}
                  placeholder="Enter transfer reference"
                  placeholderTextColor={palette.muted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={100}
                  editable={!disabled}
                  value={paymentReference}
                  onChangeText={
                    setPaymentReference
                  }
                />

                <Text style={styles.label}>
                  Amount transferred (NGN)
                </Text>

                <TextInput
                  accessibilityLabel="Amount transferred in naira"
                  style={styles.input}
                  placeholder="0.00"
                  placeholderTextColor={palette.muted}
                  keyboardType="decimal-pad"
                  maxLength={16}
                  editable={!disabled}
                  value={amount}
                  onChangeText={setAmount}
                />

                <Text style={styles.label}>
                  Transfer date (YYYY-MM-DD)
                </Text>

                <TextInput
                  accessibilityLabel="Transfer date"
                  style={styles.input}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={palette.muted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={10}
                  editable={!disabled}
                  value={transferDate}
                  onChangeText={
                    setTransferDate
                  }
                />

                <View style={styles.evidence}>

                  <View style={styles.heading}>

                    <FileImage
                      size={21}
                      color={palette.goldDark}
                    />

                    <Text style={styles.strong}>
                      Receipt image (optional)
                    </Text>

                  </View>

                  <Text style={ui.small}>
                    JPEG or PNG, maximum 1 MB.
                    Only select the actual transfer
                    receipt. Never include passwords,
                    card PINs or OTPs.
                  </Text>

                  <Button
                    secondary
                    disabled={disabled}
                    onPress={() => {
                      void selectReceipt();
                    }}
                  >
                    {picking
                      ? 'Selecting image...'
                      : photo
                        ? 'Replace receipt image'
                        : 'Select receipt image'}
                  </Button>

                  {photo && (
                    <>

                      <Image
                        source={{
                          uri:
                            `data:${photo.mime};base64,${photo.base64}`,
                        }}

                        style={
                          styles.receiptImage
                        }

                        contentFit="contain"

                        cachePolicy="none"

                        accessibilityLabel="Selected transfer receipt"
                      />

                      <Button
                        secondary
                        disabled={disabled}
                        onPress={() =>
                          setPhoto(null)
                        }
                      >
                        Remove receipt image
                      </Button>

                    </>
                  )}

                </View>

              </View>
            )}

            <Text style={styles.label}>
              {mode === 'evidence'
                ? 'Additional payment notes'
                : 'Your message'}
            </Text>

            <TextInput
              accessibilityLabel={
                mode === 'evidence'
                  ? 'Payment notes'
                  : 'Your message'
              }

              style={[
                styles.input,
                styles.messageInput,
              ]}

              multiline

              maxLength={1500}

              editable={!disabled}

              value={body}

              textAlignVertical="top"

              placeholder={
                mode === 'evidence'
                  ? 'Additional transfer information'
                  : 'Write your message...'
              }

              placeholderTextColor={
                palette.muted
              }

              onChangeText={setBody}
            />

            <Text style={ui.small}>
              {body.length}/1500
            </Text>

            <Button
              disabled={
                disabled ||
                (
                  mode === 'evidence' &&
                  !evidenceAllowed
                )
              }
              onPress={() => {
                void submit();
              }}
            >
              {chat.busy
                ? 'Processing...'
                : mode === 'evidence'
                  ? 'Submit evidence'
                  : 'Send message'}
            </Button>

          </View>

        </>
      ) : null}

      {/* UNCERTAIN REQUEST RECOVERY */}

      {chat.pending && (
        <View style={styles.automatic}>

          <Text style={styles.strong}>
            Submission awaiting confirmation
          </Text>

          <Text style={styles.body}>
            Retry the same submission to prevent
            duplicate messages or payment evidence.
          </Text>

          <Button
            disabled={
              chat.busy ||
              !foreground
            }
            onPress={() => {
              void retrySubmission();
            }}
          >
            Retry same submission
          </Button>

        </View>
      )}

      {(error || chat.operationError) && (
        <Text
          style={ui.error}
          accessibilityLiveRegion="polite"
        >
          {error || chat.operationError}
        </Text>
      )}

      {!!notice && (
        <Text
          style={styles.success}
          accessibilityLiveRegion="polite"
        >
          {notice}
        </Text>
      )}

      <Text style={ui.small}>
        Messages refresh automatically while the
        conversation is open. Routine order updates
        are automated. Personal replies are sent
        by Golden Rose.
      </Text>

    </View>
  );
}

/* =====================================================
   RESPONSIVE SEASONAL STYLES
===================================================== */

const baseStyles = StyleSheet.create({
  container: {
    gap: 16,
    width: '100%',
    minWidth: 0,
  },

  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
  },

  identity: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },

  strong: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 22,
  },

  body: {
    color: colors.text,
    fontSize: 14,
    lineHeight: 23,
  },

  automatic: {
    padding: 17,
    gap: 14,
    backgroundColor: colors.cream,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },

  balance: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 14,
    gap: 6,
  },

  amount: {
    color: colors.goldDark,
    fontSize: 21,
    fontWeight: '700',
    lineHeight: 29,
  },

  history: {
    gap: 14,
    width: '100%',
    minWidth: 0,
  },

  bubble: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 15,
    padding: 14,
    gap: 12,
    maxWidth: '94%',
    minWidth: 190,
  },

  ownBubble: {
    alignSelf: 'flex-end',
    backgroundColor: colors.cream,
  },

  receivedBubble: {
    alignSelf: 'flex-start',
    backgroundColor: colors.surface,
  },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },

  evidence: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.surface,
    padding: 14,
    gap: 10,
  },

  status: {
    color: colors.goldDark,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 20,
  },

  fields: {
    gap: 13,
  },

  label: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
  },

  input: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    color: colors.text,
    borderRadius: 11,
    paddingHorizontal: 13,
    paddingVertical: 12,
    fontSize: 16,
    minHeight: 48,
    width: '100%',
  },

  messageInput: {
    minHeight: 112,
    paddingTop: 13,
    lineHeight: 23,
  },

  receiptImage: {
    width: '100%',
    height: 260,
    borderRadius: 10,
    backgroundColor: colors.cream,
  },

  success: {
    color: colors.success,
    fontSize: 14,
    lineHeight: 22,
  },
});