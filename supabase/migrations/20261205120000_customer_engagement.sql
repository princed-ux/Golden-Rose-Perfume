BEGIN;

CREATE TABLE golden_rose.engagement_articles (
  id uuid PRIMARY KEY, title text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 12000),
  topic text NOT NULL DEFAULT 'Fragrance guide' CHECK (length(topic) <= 80),
  cover text CHECK (cover ~ '^[0-9a-f-]{36}\.(jpg|png|webp)$'),
  product_id uuid REFERENCES golden_rose.products(id) ON DELETE SET NULL,
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','published','archived')),
  publish_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE golden_rose.engagement_campaigns (
  id uuid PRIMARY KEY, title text NOT NULL CHECK (length(title) BETWEEN 1 AND 100),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  kind text NOT NULL CHECK (kind IN ('general','offers','arrivals','education','amara')),
  audience text NOT NULL CHECK (audience IN ('public','registered','new','established','selected')),
  selected uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(selected) <= 100),
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','scheduled','published','archived','cancelled')),
  publish_at timestamptz, published_at timestamptz, push boolean NOT NULL DEFAULT false,
  image text CHECK (image ~ '^[0-9a-f-]{36}\.(jpg|png|webp)$'),
  destination text CHECK (destination IN ('product','category','article')),
  destination_id uuid,
  CHECK ((destination IS NULL) = (destination_id IS NULL)),
  CHECK (audience <> 'public' OR kind = 'general'),
  CHECK (audience <> 'selected' OR cardinality(selected) > 0)
);
CREATE TABLE golden_rose.engagement_preferences (
  customer_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  push boolean NOT NULL DEFAULT false,
  offers boolean NOT NULL DEFAULT false, arrivals boolean NOT NULL DEFAULT false,
  education boolean NOT NULL DEFAULT false, amara boolean NOT NULL DEFAULT false,
  service boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE golden_rose.engagement_recipients (
  campaign_id uuid NOT NULL REFERENCES golden_rose.engagement_campaigns(id),
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  PRIMARY KEY (campaign_id,customer_id)
);
CREATE TABLE golden_rose.engagement_reads (
  campaign_id uuid NOT NULL REFERENCES golden_rose.engagement_campaigns(id),
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (campaign_id,customer_id)
);
CREATE TABLE golden_rose.engagement_devices (
  id uuid PRIMARY KEY, customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE, platform text NOT NULL CHECK (platform IN ('ios','android')),
  active boolean NOT NULL DEFAULT true, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE golden_rose.engagement_push (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES golden_rose.engagement_campaigns(id),
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  device_id uuid NOT NULL REFERENCES golden_rose.engagement_devices(id) ON DELETE CASCADE,
  state text NOT NULL DEFAULT 'queued' CHECK (state IN
    ('queued','sending','accepted','provider_confirmed','rejected','uncertain','cancelled')),
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  available_at timestamptz NOT NULL DEFAULT now(), changed_at timestamptz NOT NULL DEFAULT now(),
  ticket text UNIQUE, code text,
  UNIQUE (campaign_id,device_id)
);
CREATE TABLE golden_rose.engagement_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, entity_id uuid NOT NULL,
  actor_id uuid, action text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE golden_rose.engagement_articles ENABLE ROW LEVEL SECURITY;
ALTER TABLE golden_rose.engagement_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE golden_rose.engagement_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE golden_rose.engagement_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE golden_rose.engagement_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE golden_rose.engagement_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE golden_rose.engagement_push ENABLE ROW LEVEL SECURITY;
ALTER TABLE golden_rose.engagement_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON golden_rose.engagement_articles,golden_rose.engagement_campaigns,
  golden_rose.engagement_preferences,golden_rose.engagement_recipients,golden_rose.engagement_reads,
  golden_rose.engagement_devices,golden_rose.engagement_push,golden_rose.engagement_audit FROM PUBLIC,anon,authenticated;
CREATE INDEX engagement_due ON golden_rose.engagement_campaigns(publish_at) WHERE state='scheduled';
CREATE INDEX engagement_publications ON golden_rose.engagement_campaigns(published_at DESC,id) WHERE state='published';
CREATE INDEX engagement_journal ON golden_rose.engagement_articles(publish_at DESC,id) WHERE state='published';
CREATE INDEX engagement_recipient_customer ON golden_rose.engagement_recipients(customer_id,campaign_id);
CREATE INDEX engagement_device_owner ON golden_rose.engagement_devices(customer_id) WHERE active;
CREATE INDEX engagement_push_ready ON golden_rose.engagement_push(available_at,id) WHERE state IN ('queued','accepted');
CREATE INDEX engagement_device_rate ON golden_rose.engagement_push(device_id,changed_at DESC);
CREATE INDEX engagement_audit_entity ON golden_rose.engagement_audit(entity_id,created_at DESC);

-- Image metadata is public only while the corresponding content is visible.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES ('golden-rose-engagement','golden-rose-engagement',false,700000,ARRAY['image/jpeg','image/png','image/webp']);
CREATE FUNCTION golden_rose.is_public_engagement_image(path text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS (SELECT FROM golden_rose.engagement_articles
    WHERE cover=path AND state='published' AND publish_at<=now())
  OR EXISTS (SELECT FROM golden_rose.engagement_campaigns
    WHERE image=path AND state='published' AND audience='public');
$$;
REVOKE ALL ON FUNCTION golden_rose.is_public_engagement_image(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION golden_rose.is_public_engagement_image(text) TO anon,authenticated;
CREATE POLICY "Owner uploads engagement images" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id='golden-rose-engagement' AND (SELECT golden_rose.can_manage_customer_appearance()));
CREATE POLICY "Published engagement image access" ON storage.objects FOR SELECT TO anon,authenticated
  USING (bucket_id='golden-rose-engagement' AND golden_rose.is_public_engagement_image(name));
CREATE POLICY "Owner reads engagement images" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id='golden-rose-engagement' AND (SELECT golden_rose.can_manage_customer_appearance()));

CREATE FUNCTION golden_rose.engagement_customer() RETURNS uuid
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT u.id FROM auth.users u WHERE u.id=auth.uid()
  AND u.email_confirmed_at IS NOT NULL AND NOT coalesce(u.is_anonymous,false)
  AND NOT EXISTS (SELECT FROM golden_rose.staff_members s WHERE s.user_id=u.id);
$$;
CREATE FUNCTION golden_rose.engagement_allowed(kind text, prefs golden_rose.engagement_preferences)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
  SELECT CASE kind WHEN 'offers' THEN coalesce(prefs.offers,false)
    WHEN 'arrivals' THEN coalesce(prefs.arrivals,false)
    WHEN 'education' THEN coalesce(prefs.education,false)
    WHEN 'amara' THEN coalesce(prefs.amara,false)
    WHEN 'general' THEN true ELSE false END;
$$;
CREATE FUNCTION golden_rose.engagement_visible(viewer uuid) RETURNS SETOF golden_rose.engagement_campaigns
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT c.* FROM golden_rose.engagement_campaigns c
  LEFT JOIN golden_rose.engagement_preferences p ON p.customer_id=viewer
  WHERE c.state='published' AND golden_rose.engagement_allowed(c.kind,p)
    AND (c.audience='public' OR EXISTS (SELECT FROM golden_rose.engagement_recipients r
      WHERE r.campaign_id=c.id AND r.customer_id=viewer));
$$;

CREATE FUNCTION golden_rose.is_recipient_engagement_image(path text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS (SELECT FROM golden_rose.engagement_visible(golden_rose.engagement_customer())
    WHERE image=path);
$$;
REVOKE ALL ON FUNCTION golden_rose.is_recipient_engagement_image(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION golden_rose.is_recipient_engagement_image(text) TO authenticated;
CREATE POLICY "Recipients read campaign images" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id='golden-rose-engagement' AND golden_rose.is_recipient_engagement_image(name));

-- The same release operation serves immediate publication and the scheduled worker.
CREATE FUNCTION golden_rose.release_engagement(target uuid DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE campaign golden_rose.engagement_campaigns;
BEGIN
  FOR campaign IN
    SELECT * FROM golden_rose.engagement_campaigns c
    WHERE c.state='scheduled' AND c.publish_at<=now() AND (target IS NULL OR c.id=target)
    ORDER BY c.publish_at,c.id LIMIT 10 FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE golden_rose.engagement_campaigns SET state='published',published_at=now() WHERE id=campaign.id;
    INSERT INTO golden_rose.engagement_recipients(campaign_id,customer_id)
    SELECT campaign.id,u.id FROM auth.users u
    LEFT JOIN golden_rose.engagement_preferences p ON p.customer_id=u.id
    WHERE u.email_confirmed_at IS NOT NULL AND NOT coalesce(u.is_anonymous,false)
      AND NOT EXISTS (SELECT FROM golden_rose.staff_members s WHERE s.user_id=u.id)
      AND golden_rose.engagement_allowed(campaign.kind,p)
      AND (campaign.audience IN ('public','registered')
        OR (campaign.audience='new' AND u.created_at>=now()-interval '30 days')
        OR (campaign.audience='established' AND u.created_at<now()-interval '30 days')
        OR (campaign.audience='selected' AND u.id=ANY(campaign.selected)))
    ON CONFLICT DO NOTHING;
    IF campaign.push THEN
      INSERT INTO golden_rose.engagement_push(campaign_id,customer_id,device_id)
      SELECT campaign.id,r.customer_id,d.id FROM golden_rose.engagement_recipients r
      JOIN golden_rose.engagement_devices d ON d.customer_id=r.customer_id AND d.active
      JOIN golden_rose.engagement_preferences p ON p.customer_id=r.customer_id AND p.push
      WHERE r.campaign_id=campaign.id ON CONFLICT DO NOTHING;
    END IF;
    INSERT INTO golden_rose.engagement_audit(entity_id,actor_id,action)
    VALUES (campaign.id,auth.uid(),'campaign.published');
  END LOOP;
END;
$$;

CREATE FUNCTION public.gr_engagement_owner(action text, input jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE target uuid; change_count integer; when_at timestamptz; link_type text; link_id uuid;
BEGIN
  IF NOT coalesce(golden_rose.can_manage_customer_appearance(),false) THEN
    RAISE EXCEPTION 'Active owner access is required' USING ERRCODE='42501';
  END IF;
  IF action='list' THEN
    RETURN jsonb_build_object(
      'campaigns',coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.sort_at DESC) FROM
        (SELECT e.*,coalesce(e.publish_at,e.published_at,'infinity'::timestamptz) sort_at,
          (SELECT count(*) FROM golden_rose.engagement_recipients WHERE campaign_id=e.id) eligible,
          (SELECT count(*) FROM golden_rose.engagement_reads WHERE campaign_id=e.id) reads,
          (SELECT coalesce(jsonb_object_agg(t.state,t.count),'{}') FROM
            (SELECT state,count(*) FROM golden_rose.engagement_push WHERE campaign_id=e.id GROUP BY state) t) deliveries
         FROM golden_rose.engagement_campaigns e ORDER BY sort_at DESC,id LIMIT 50) c),'[]'),
      'articles',coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.updated_at DESC) FROM
        (SELECT * FROM golden_rose.engagement_articles ORDER BY updated_at DESC LIMIT 50) a),'[]'),
      'customers',(SELECT coalesce(jsonb_agg(to_jsonb(found)),'[]') FROM (
        SELECT u.id,u.email FROM auth.users u WHERE length(trim(input->>'customer'))>=3
        AND strpos(lower(u.email),lower(left(trim(input->>'customer'),150)))>0
        AND u.email_confirmed_at IS NOT NULL AND NOT coalesce(u.is_anonymous,false)
        AND NOT EXISTS (SELECT FROM golden_rose.staff_members s WHERE s.user_id=u.id)
        ORDER BY u.email LIMIT 15) found),
      'choices',(SELECT coalesce(jsonb_agg(to_jsonb(choices)),'[]') FROM (
        (SELECT id,name title,'product' type FROM golden_rose.products WHERE is_active AND is_published ORDER BY name LIMIT 80)
        UNION ALL (SELECT c.id,c.name,'category' FROM golden_rose.categories c WHERE c.is_active AND EXISTS
          (SELECT FROM golden_rose.products p WHERE p.category_id=c.id AND p.is_published AND p.is_active) ORDER BY name LIMIT 50)
        UNION ALL (SELECT id,title,'article' FROM golden_rose.engagement_articles WHERE state='published'
          AND publish_at<=now() ORDER BY title LIMIT 50)) choices),
      'push_installations',(SELECT count(*) FROM golden_rose.engagement_devices WHERE active),
      'eligible_accounts',(SELECT count(*) FROM auth.users u WHERE u.email_confirmed_at IS NOT NULL
        AND NOT coalesce(u.is_anonymous,false) AND NOT EXISTS (SELECT FROM golden_rose.staff_members s WHERE s.user_id=u.id)),
      'promotional_opt_ins',(SELECT count(*) FROM golden_rose.engagement_preferences WHERE offers));
  END IF;
  target := (input->>'id')::uuid;
  IF target IS NULL THEN RAISE EXCEPTION 'Missing request identifier'; END IF;
  IF action='campaign.save' THEN
    link_type := nullif(input->>'destination','');
    link_id := nullif(input->>'destination_id','')::uuid;
    IF link_type IS NOT NULL AND NOT coalesce(CASE link_type
      WHEN 'product' THEN EXISTS (SELECT FROM golden_rose.products WHERE id=link_id AND is_active AND is_published)
      WHEN 'category' THEN EXISTS (SELECT FROM golden_rose.categories c JOIN golden_rose.products p ON p.category_id=c.id
        WHERE c.id=link_id AND c.is_active AND p.is_active AND p.is_published)
      WHEN 'article' THEN EXISTS (SELECT FROM golden_rose.engagement_articles WHERE id=link_id AND state='published' AND publish_at<=now())
      ELSE false END,false) THEN RAISE EXCEPTION 'Choose a published destination'; END IF;
    INSERT INTO golden_rose.engagement_campaigns AS c(id,title,body,kind,audience,selected,push,image,destination,destination_id)
    VALUES (target,trim(input->>'title'),trim(input->>'body'),input->>'kind',input->>'audience',
      coalesce(ARRAY(SELECT DISTINCT jsonb_array_elements_text(coalesce(input->'selected','[]'))::uuid),'{}'),
      coalesce((input->>'push')::boolean,false),nullif(input->>'image',''),link_type,link_id)
    ON CONFLICT (id) DO UPDATE SET title=excluded.title,body=excluded.body,kind=excluded.kind,
      audience=excluded.audience,selected=excluded.selected,push=excluded.push,image=excluded.image,
      destination=excluded.destination,destination_id=excluded.destination_id WHERE c.state='draft';
  ELSIF action IN ('campaign.publish','campaign.schedule') THEN
    IF (input->'confirm') IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Confirm audience and channels'; END IF;
    when_at := CASE WHEN action='campaign.publish' THEN now() ELSE (input->>'publish_at')::timestamptz END;
    IF when_at IS NULL OR (action='campaign.schedule' AND when_at<=now()) THEN RAISE EXCEPTION 'Choose a future Lagos time'; END IF;
    UPDATE golden_rose.engagement_campaigns SET state='scheduled',publish_at=when_at WHERE id=target AND state='draft';
    IF FOUND AND action='campaign.publish' THEN PERFORM golden_rose.release_engagement(target); END IF;
  ELSIF action IN ('campaign.cancel','campaign.archive') THEN
    UPDATE golden_rose.engagement_campaigns SET state=CASE WHEN action='campaign.cancel' THEN 'cancelled' ELSE 'archived' END
    WHERE id=target AND ((action='campaign.cancel' AND state='scheduled') OR
      (action='campaign.archive' AND state IN ('published','draft','cancelled')));
  ELSIF action='article.save' THEN
    link_id := nullif(input->>'product_id','')::uuid;
    IF link_id IS NOT NULL AND NOT EXISTS (SELECT FROM golden_rose.products WHERE id=link_id AND is_active AND is_published)
      THEN RAISE EXCEPTION 'Choose a published product'; END IF;
    INSERT INTO golden_rose.engagement_articles AS a(id,title,body,topic,cover,product_id)
    VALUES(target,trim(input->>'title'),trim(input->>'body'),trim(coalesce(input->>'topic','Fragrance guide')),
      nullif(input->>'cover',''),link_id)
    ON CONFLICT (id) DO UPDATE SET title=excluded.title,body=excluded.body,topic=excluded.topic,
      cover=excluded.cover,product_id=excluded.product_id,updated_at=now() WHERE a.state='draft';
  ELSIF action IN ('article.publish','article.unpublish','article.archive') THEN
    UPDATE golden_rose.engagement_articles SET updated_at=now(),
      state=CASE action WHEN 'article.publish' THEN 'published' WHEN 'article.unpublish' THEN 'draft' ELSE 'archived' END,
      publish_at=CASE WHEN action='article.publish' THEN coalesce(nullif(input->>'publish_at','')::timestamptz,now()) END
    WHERE id=target AND state<>'archived' AND
      ((action='article.publish' AND state='draft') OR (action='article.unpublish' AND state='published') OR action='article.archive');
  ELSE RAISE EXCEPTION 'Unsupported engagement operation';
  END IF;
  GET DIAGNOSTICS change_count=ROW_COUNT;
  IF change_count>0 THEN
    INSERT INTO golden_rose.engagement_audit(entity_id,actor_id,action) VALUES (target,auth.uid(),action);
  ELSIF NOT (action IN ('campaign.publish','campaign.schedule') AND EXISTS
    (SELECT FROM golden_rose.engagement_campaigns WHERE id=target AND
      ((action='campaign.publish' AND state='published') OR
       (action='campaign.schedule' AND state IN ('scheduled','published') AND publish_at=when_at)))) THEN
    RAISE EXCEPTION 'Content is no longer in the expected state';
  END IF;
  RETURN jsonb_build_object('ok',true);
END;
$$;

CREATE FUNCTION public.gr_engagement_feed(view_name text DEFAULT 'inbox', page_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE viewer uuid:=golden_rose.engagement_customer(); page integer:=least(greatest(coalesce(page_offset,0),0),20000);
BEGIN
  IF view_name='journal' THEN
    RETURN jsonb_build_object('items',coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.publish_at DESC,a.id)
      FROM (SELECT id,title,body,topic,cover,publish_at,CASE WHEN EXISTS
        (SELECT FROM golden_rose.products p WHERE p.id=j.product_id AND p.is_active AND p.is_published)
        THEN product_id END product_id FROM golden_rose.engagement_articles j
        WHERE state='published' AND publish_at<=now() ORDER BY publish_at DESC,id OFFSET page LIMIT 21) a),'[]'));
  END IF;
  IF view_name<>'inbox' THEN RAISE EXCEPTION 'Invalid feed'; END IF;
  RETURN jsonb_build_object(
    'unread',CASE WHEN viewer IS NULL THEN 0 ELSE (SELECT count(*) FROM golden_rose.engagement_visible(viewer) c
      WHERE NOT EXISTS (SELECT FROM golden_rose.engagement_reads r WHERE r.campaign_id=c.id AND r.customer_id=viewer)) END,
    'items',coalesce((SELECT jsonb_agg(to_jsonb(row) ORDER BY row.published_at DESC,row.id) FROM (
      SELECT c.id,c.title,c.body,c.kind,c.published_at,
        c.image,c.destination,
        CASE c.destination
          WHEN 'product' THEN (SELECT p.id FROM golden_rose.products p WHERE p.id=c.destination_id AND p.is_active AND p.is_published)
          WHEN 'category' THEN (SELECT a.id FROM golden_rose.categories a WHERE a.id=c.destination_id AND a.is_active)
          WHEN 'article' THEN (SELECT a.id FROM golden_rose.engagement_articles a WHERE a.id=c.destination_id
            AND a.state='published' AND a.publish_at<=now()) END destination_id,
        CASE WHEN c.destination='category' THEN (SELECT a.name FROM golden_rose.categories a
          WHERE a.id=c.destination_id AND a.is_active) END destination_name,
        (viewer IS NULL OR r.read_at IS NOT NULL) is_read
      FROM golden_rose.engagement_visible(viewer) c
      LEFT JOIN golden_rose.engagement_reads r ON r.campaign_id=c.id AND r.customer_id=viewer
      ORDER BY c.published_at DESC,c.id OFFSET page LIMIT 21
    ) row),'[]'));
END;
$$;

CREATE FUNCTION public.gr_engagement_customer(action text, input jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE viewer uuid:=golden_rose.engagement_customer(); installation uuid;
BEGIN
  IF viewer IS NULL THEN RAISE EXCEPTION 'Verified customer sign-in is required' USING ERRCODE='42501'; END IF;
  IF action='preferences' THEN
    RETURN jsonb_build_object('preferences',coalesce(
      (SELECT to_jsonb(p)-'customer_id'-'updated_at' FROM golden_rose.engagement_preferences p WHERE customer_id=viewer),
      jsonb_build_object('push',false,'offers',false,'arrivals',false,'education',false,'amara',false,'service',true)));
  ELSIF action='preference.save' THEN
    IF coalesce(input->>'key','') NOT IN ('push','offers','arrivals','education','amara','service')
      OR jsonb_typeof(input->'value') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Invalid preference'; END IF;
    INSERT INTO golden_rose.engagement_preferences(customer_id) VALUES(viewer) ON CONFLICT DO NOTHING;
    EXECUTE format('UPDATE golden_rose.engagement_preferences SET %I=$1, updated_at=now() WHERE customer_id=$2',input->>'key')
      USING (input->>'value')::boolean,viewer;
  ELSIF action IN ('read','read.all') THEN
    INSERT INTO golden_rose.engagement_reads(campaign_id,customer_id)
    SELECT c.id,viewer FROM golden_rose.engagement_visible(viewer) c
    WHERE action='read.all' OR c.id=(input->>'id')::uuid ON CONFLICT DO NOTHING;
  ELSIF action IN ('device.register','device.detach') THEN
    installation := (input->>'id')::uuid;
    IF installation IS NULL THEN RAISE EXCEPTION 'Missing installation'; END IF;
    IF action='device.detach' THEN
      UPDATE golden_rose.engagement_devices SET active=false,updated_at=now() WHERE id=installation AND customer_id=viewer;
    ELSE
      IF NOT EXISTS (SELECT FROM golden_rose.engagement_preferences WHERE customer_id=viewer AND push)
        OR coalesce(input->>'token','') !~ '^(Expo|Exponent)PushToken\[[A-Za-z0-9_-]{10,120}\]$'
        THEN RAISE EXCEPTION 'Push registration requires device consent and a valid token'; END IF;
      -- Serialize a token move and release the old binding without reassigning its queued deliveries.
      PERFORM pg_advisory_xact_lock(hashtextextended(input->>'token',0));
      UPDATE golden_rose.engagement_devices SET active=false,token='retired:'||id,updated_at=now()
      WHERE token=input->>'token' AND id<>installation;
      INSERT INTO golden_rose.engagement_devices(id,customer_id,token,platform)
      VALUES (installation,viewer,input->>'token',input->>'platform')
      ON CONFLICT (id) DO UPDATE SET customer_id=excluded.customer_id,token=excluded.token,
        platform=excluded.platform,active=true,updated_at=now();
    END IF;
  ELSE RAISE EXCEPTION 'Unsupported customer operation';
  END IF;
  RETURN jsonb_build_object('ok',true);
END;
$$;

CREATE FUNCTION public.gr_engagement_worker(action text, input jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job golden_rose.engagement_push; destination_state text; error_code text; claimed_jobs jsonb;
BEGIN
  IF action='publish' THEN
    PERFORM golden_rose.release_engagement();
    RETURN '{}'::jsonb;
  ELSIF action='claim' THEN
    PERFORM golden_rose.release_engagement();
    UPDATE golden_rose.engagement_push SET state='uncertain',code='worker_interrupted',changed_at=now()
      WHERE state='sending' AND changed_at<now()-interval '10 minutes';
    UPDATE golden_rose.engagement_push q SET state='cancelled',changed_at=now()
      WHERE q.state='queued' AND (
      q.available_at<now()-interval '7 days' OR NOT EXISTS (
        SELECT FROM golden_rose.engagement_devices d JOIN golden_rose.engagement_preferences p ON p.customer_id=q.customer_id
        JOIN golden_rose.engagement_campaigns c ON c.id=q.campaign_id
        WHERE d.id=q.device_id AND d.customer_id=q.customer_id AND d.active AND p.push AND c.state='published'
          AND golden_rose.engagement_allowed(c.kind,p)));
    IF extract(hour FROM now() AT TIME ZONE 'Africa/Lagos') NOT BETWEEN 8 AND 19 OR
       NOT pg_try_advisory_xact_lock(834217001::bigint) THEN RETURN '[]'; END IF;
    WITH candidates AS (
      SELECT DISTINCT ON(q.device_id) q.id,q.device_id,q.available_at
      FROM golden_rose.engagement_push q
      WHERE q.state='queued' AND q.available_at<=now() AND q.attempts<5
        AND NOT EXISTS (SELECT FROM golden_rose.engagement_push recent
          WHERE recent.device_id=q.device_id AND recent.id<>q.id
          AND recent.state IN ('sending','accepted','provider_confirmed','uncertain')
          AND recent.changed_at>now()-interval '1 hour')
      ORDER BY q.device_id,q.available_at,q.id
    ), claimed AS (
      UPDATE golden_rose.engagement_push q SET state='sending',attempts=attempts+1,changed_at=now()
      FROM (SELECT id FROM candidates ORDER BY available_at,id LIMIT 100) picked
      WHERE q.id=picked.id RETURNING q.id,q.device_id,q.customer_id
    )
    SELECT jsonb_agg(jsonb_build_object('id',q.id,'token',d.token)) INTO claimed_jobs
    FROM claimed q JOIN golden_rose.engagement_devices d ON d.id=q.device_id AND d.customer_id=q.customer_id AND d.active;
    RETURN coalesce(claimed_jobs, '[]');
  ELSIF action='receipts' THEN
    RETURN coalesce((SELECT jsonb_agg(to_jsonb(q)) FROM (SELECT id,ticket
      FROM golden_rose.engagement_push WHERE state='accepted' AND available_at<=now()
      ORDER BY available_at,id LIMIT 300) q),'[]');
  ELSIF action='result' THEN
    SELECT * INTO job FROM golden_rose.engagement_push WHERE id=(input->>'id')::uuid FOR UPDATE;
    IF job.id IS NULL OR job.state NOT IN ('sending','accepted') THEN RETURN '{}'::jsonb; END IF;
    destination_state := input->>'state';
    error_code := left(input->>'code',70);
    IF (job.state='sending' AND destination_state NOT IN ('accepted','queued','rejected','uncertain')) OR
       (job.state='accepted' AND destination_state NOT IN ('accepted','provider_confirmed','rejected','uncertain')) OR
       destination_state IS NULL THEN RAISE EXCEPTION 'Invalid worker state transition'; END IF;
    IF destination_state='queued' AND job.attempts>=5 THEN destination_state:='rejected'; END IF;
    IF destination_state='accepted' AND job.state='accepted' AND job.changed_at <now()-interval '24 hours'
      THEN destination_state:='uncertain'; error_code:='receipt_unavailable'; END IF;
    UPDATE golden_rose.engagement_push SET state=destination_state,code=error_code,
      ticket=coalesce(nullif(input->>'ticket',''),ticket),
      changed_at=CASE WHEN job.state='accepted' AND destination_state='accepted' THEN changed_at ELSE now() END,
      available_at=CASE WHEN destination_state='queued' THEN now()+make_interval(mins => (2^job.attempts)::integer)
        WHEN destination_state='accepted' THEN now()+interval '15 minutes' ELSE available_at END WHERE id=job.id;
    IF error_code='DeviceNotRegistered' THEN
      UPDATE golden_rose.engagement_devices SET active=false WHERE id=job.device_id AND customer_id=job.customer_id
        AND updated_at<=job.changed_at;
    END IF;
    RETURN '{}'::jsonb;
  END IF;
  RAISE EXCEPTION 'Unsupported worker operation';
END;
$$;

REVOKE ALL ON FUNCTION golden_rose.engagement_customer(),
  golden_rose.engagement_allowed(text,golden_rose.engagement_preferences),
  golden_rose.engagement_visible(uuid),golden_rose.release_engagement(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gr_engagement_owner(text,jsonb),public.gr_engagement_feed(text,integer),
  public.gr_engagement_customer(text,jsonb),public.gr_engagement_worker(text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gr_engagement_owner(text,jsonb),public.gr_engagement_customer(text,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.gr_engagement_feed(text,integer) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gr_engagement_worker(text,jsonb) TO service_role;
COMMIT;
