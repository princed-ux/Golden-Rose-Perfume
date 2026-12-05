-- Run against an isolated database after installing the engagement migration.
BEGIN;
INSERT INTO auth.users(id,email,created_at,email_confirmed_at,is_anonymous) VALUES
 ('10000000-0000-4000-8000-000000000001','owner@example.invalid',now(),now(),false),
 ('10000000-0000-4000-8000-000000000002','cashier@example.invalid',now(),now(),false),
 ('10000000-0000-4000-8000-000000000003','first@example.invalid',now(),now(),false),
 ('10000000-0000-4000-8000-000000000004','second@example.invalid',now(),now(),false);
INSERT INTO golden_rose.staff_members(user_id,role,status) VALUES
 ('10000000-0000-4000-8000-000000000001','owner','active'),
 ('10000000-0000-4000-8000-000000000002','cashier','active');
DO $$
DECLARE
 owner uuid:='10000000-0000-4000-8000-000000000001';
 cashier uuid:='10000000-0000-4000-8000-000000000002';
 first_customer uuid:='10000000-0000-4000-8000-000000000003';
 second_customer uuid:='10000000-0000-4000-8000-000000000004';
 campaign uuid:=gen_random_uuid();
 scheduled uuid:=gen_random_uuid();
 device uuid:=gen_random_uuid();
 article uuid:=gen_random_uuid();
 job uuid;
 viewer uuid;
 payload jsonb;
BEGIN
  IF has_function_privilege('anon','public.gr_engagement_owner(text,jsonb)','EXECUTE')
    OR has_function_privilege('authenticated','public.gr_engagement_worker(text,jsonb)','EXECUTE')
    OR has_table_privilege('authenticated','golden_rose.engagement_devices','SELECT') THEN
    RAISE EXCEPTION 'Private access grants are invalid'; END IF;
  FOREACH viewer IN ARRAY ARRAY[cashier,first_customer] LOOP
    PERFORM set_config('request.jwt.claim.sub',viewer::text,true);
    BEGIN
      PERFORM public.gr_engagement_owner('list');
      RAISE EXCEPTION 'Owner operation allowed to non-owner';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
  PERFORM set_config('request.jwt.claim.sub',first_customer::text,true);
  PERFORM public.gr_engagement_customer('preference.save','{"key":"offers","value":true}');
  PERFORM public.gr_engagement_customer('preference.save','{"key":"push","value":true}');
  payload:=jsonb_build_object('id',device,'platform','ios','token','ExpoPushToken[synthetic_fixture_token]');
  PERFORM public.gr_engagement_customer('device.register',payload);
  PERFORM set_config('request.jwt.claim.sub',owner::text,true);
  PERFORM public.gr_engagement_owner('campaign.save',jsonb_build_object(
    'id',campaign,'title','Isolated offer','body','Only visible to the opted-in fixture',
    'kind','offers','audience','registered','push',true));
  PERFORM public.gr_engagement_owner('campaign.publish',jsonb_build_object('id',campaign,'confirm',true));
  PERFORM public.gr_engagement_owner('campaign.publish',jsonb_build_object('id',campaign,'confirm',true));
  IF (SELECT count(*) FROM golden_rose.engagement_recipients WHERE campaign_id=campaign)<>1
     OR (SELECT count(*) FROM golden_rose.engagement_push WHERE campaign_id=campaign)<>1
    THEN RAISE EXCEPTION 'Consent or duplicate protection failed'; END IF;
  PERFORM public.gr_engagement_owner('campaign.save',jsonb_build_object(
    'id',scheduled,'title','Future announcement','body','Scheduled preview','kind','general','audience','public'));
  PERFORM public.gr_engagement_owner('campaign.schedule',jsonb_build_object(
    'id',scheduled,'confirm',true,'publish_at',now()+interval '1 hour'));
  PERFORM public.gr_engagement_worker('publish');
  IF (SELECT state FROM golden_rose.engagement_campaigns WHERE id=scheduled)<>'scheduled'
    THEN RAISE EXCEPTION 'Future campaign released early'; END IF;
  UPDATE golden_rose.engagement_campaigns SET publish_at=now()-interval '1 second' WHERE id=scheduled;
  PERFORM public.gr_engagement_worker('publish');
  IF (SELECT state FROM golden_rose.engagement_campaigns WHERE id=scheduled)<>'published'
    THEN RAISE EXCEPTION 'Due campaign failed to release'; END IF;
  PERFORM public.gr_engagement_owner('article.save',jsonb_build_object('id',article,'title','Fixture guide','body','Plain text'));
  IF jsonb_array_length(public.gr_engagement_feed('journal')->'items')<>0 THEN RAISE EXCEPTION 'Draft leaked'; END IF;
  PERFORM public.gr_engagement_owner('article.publish',jsonb_build_object('id',article));
  IF jsonb_array_length(public.gr_engagement_feed('journal')->'items')<>1 THEN RAISE EXCEPTION 'Published guide unavailable'; END IF;
  PERFORM set_config('request.jwt.claim.sub',second_customer::text,true);
  IF jsonb_array_length(public.gr_engagement_feed()->'items')<>1 THEN RAISE EXCEPTION 'Private offer leaked'; END IF;
  PERFORM public.gr_engagement_customer('read',jsonb_build_object('id',campaign));
  IF EXISTS (SELECT FROM golden_rose.engagement_reads WHERE campaign_id=campaign) THEN RAISE EXCEPTION 'Unauthorized read'; END IF;
  PERFORM set_config('request.jwt.claim.sub',first_customer::text,true);
  PERFORM public.gr_engagement_customer('read',jsonb_build_object('id',campaign));
  IF NOT EXISTS (SELECT FROM golden_rose.engagement_reads WHERE campaign_id=campaign AND customer_id=first_customer)
    THEN RAISE EXCEPTION 'Read acknowledgement failed'; END IF;
  SELECT id INTO job FROM golden_rose.engagement_push WHERE campaign_id=campaign;
  UPDATE golden_rose.engagement_push SET state='sending',attempts=1 WHERE id=job;
  PERFORM public.gr_engagement_worker('result',jsonb_build_object('id',job,'state','queued','code','rate_limited'));
  IF (SELECT state FROM golden_rose.engagement_push WHERE id=job)<>'queued' THEN RAISE EXCEPTION 'Retry transition failed'; END IF;
  PERFORM set_config('request.jwt.claim.sub',second_customer::text,true);
  PERFORM public.gr_engagement_customer('preference.save','{"key":"push","value":true}');
  PERFORM public.gr_engagement_customer('device.register',payload);
  PERFORM public.gr_engagement_worker('claim');
  IF (SELECT state FROM golden_rose.engagement_push WHERE id=job)<>'cancelled'
    THEN RAISE EXCEPTION 'Previous account retained queued push after reassignment'; END IF;
  PERFORM public.gr_engagement_customer('device.detach',jsonb_build_object('id',device));
  IF (SELECT active FROM golden_rose.engagement_devices WHERE id=device) THEN RAISE EXCEPTION 'Device detach failed'; END IF;
  PERFORM set_config('request.jwt.claim.sub',first_customer::text,true);
  PERFORM public.gr_engagement_customer('preference.save','{"key":"offers","value":false}');
  IF jsonb_array_length(public.gr_engagement_feed()->'items')<>1 THEN RAISE EXCEPTION 'Opt-out did not take effect'; END IF;
END;
$$;
ROLLBACK;
