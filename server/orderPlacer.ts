import crypto from 'crypto';
import type {
  CustomLookupApiConfig,
  OrderBrief,
  OrderCartItem,
  PlatformLiveDetailsResult,
  PlatformOrderDetailItem,
  PlatformOrderItemResult,
} from '../src/types';
import { isSafePublicHttpUrl } from './platformChecker.ts';

function normalizeDomain(input: string): string {
  return String(input || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split('?')[0]
    .split(':')[0];
}

function parseJsonSafe(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    const dataLines = trimmed
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .filter((payload) => payload && payload !== '[DONE]');
    for (let i = dataLines.length - 1; i >= 0; i--) {
      try {
        return JSON.parse(dataLines[i]);
      } catch {
        // Ignore non-JSON SSE chunks
      }
    }
    return { raw: trimmed };
  }
}

function extractErrorMsg(json: unknown, fallback: string): string {
  if (!json || typeof json !== 'object') return fallback;
  const o = json as Record<string, unknown>;
  return (
    (typeof o.detail === 'string' && o.detail) ||
    (typeof o.message === 'string' && o.message) ||
    (typeof o.error === 'string' && o.error) ||
    (typeof o.title === 'string' && o.title) ||
    fallback
  );
}

// 1. Collaborator.pro API v2 Order Engine (Project -> Cart Add -> Article/Task Update -> Complete)
async function placeCollaboratorOrders(
  apiKey: string,
  items: OrderCartItem[],
  brief: OrderBrief
): Promise<PlatformOrderItemResult[]> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    return items.map((it) => ({
      cartItemId: it.id,
      domain: it.domain,
      platformId: it.platformId,
      platformName: it.platformName,
      orderType: it.orderType,
      price: it.price,
      currency: it.currency,
      status: 'failed',
      message: 'Collaborator.pro API key is not configured.',
    }));
  }

  const headers = {
    'X-Api-Key': cleanKey,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };

  let projectId: number | null = null;
  let folderId: number | null = null;

  try {
    const projResp = await fetch('https://collaborator.pro/api/v2/public/project/list', {
      method: 'GET',
      headers,
    });
    const projJson = parseJsonSafe(await projResp.text()) as {
      items?: Array<{
        id: number;
        name: string;
        is_active?: boolean;
        folders?: Array<{ id: number; is_default?: boolean }>;
      }>;
    } | null;

    if (!projResp.ok) {
      const errMsg = extractErrorMsg(
        projJson,
        `Collaborator /project/list HTTP ${projResp.status}`
      );
      return items.map((it) => ({
        cartItemId: it.id,
        domain: it.domain,
        platformId: it.platformId,
        platformName: it.platformName,
        orderType: it.orderType,
        price: it.price,
        currency: it.currency,
        status: 'failed',
        message: errMsg,
        checkoutUrl: it.listingUrl || 'https://collaborator.pro/creator/catalog',
      }));
    }

    const activeProj =
      (projJson?.items || []).find((p) => p.is_active !== false) || projJson?.items?.[0];
    if (!activeProj?.id) {
      return items.map((it) => ({
        cartItemId: it.id,
        domain: it.domain,
        platformId: it.platformId,
        platformName: it.platformName,
        orderType: it.orderType,
        price: it.price,
        currency: it.currency,
        status: 'manual_checkout',
        message:
          'No active Project found in your Collaborator.pro account. Create 1 project in Collaborator first or complete checkout directly.',
        checkoutUrl: it.listingUrl || 'https://collaborator.pro/creator/catalog',
      }));
    }

    projectId = activeProj.id;
    const defFolder =
      (activeProj.folders || []).find((f) => f.is_default) || activeProj.folders?.[0];
    folderId = defFolder?.id || null;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Collaborator project fetch failed';
    return items.map((it) => ({
      cartItemId: it.id,
      domain: it.domain,
      platformId: it.platformId,
      platformName: it.platformName,
      orderType: it.orderType,
      price: it.price,
      currency: it.currency,
      status: 'failed',
      message: msg,
    }));
  }

  const results: PlatformOrderItemResult[] = [];
  const preparedCartIds: Array<{ cartItemId: number; resultIndex: number }> = [];

  for (const item of items) {
    try {
      let creatorId = Number(item.remoteSiteId || 0);
      if (!creatorId) {
        const cleanDom = normalizeDomain(item.domain);
        const searchResp = await fetch(
          `https://collaborator.pro/api/v2/public/creator/list?url=${encodeURIComponent(cleanDom)}&per_page=5`,
          { method: 'GET', headers }
        );
        const searchJson = parseJsonSafe(await searchResp.text()) as {
          items?: Array<{ id: number; name?: string }>;
        } | null;
        const match =
          (searchJson?.items || []).find(
            (c) => normalizeDomain(c.name || '') === cleanDom
          ) || searchJson?.items?.[0];
        if (match?.id) creatorId = Number(match.id);
      }

      if (!creatorId) {
        results.push({
          cartItemId: item.id,
          domain: item.domain,
          platformId: item.platformId,
          platformName: item.platformName,
          orderType: item.orderType,
          price: item.price,
          currency: item.currency,
          status: 'manual_checkout',
          message: 'Could not resolve Collaborator creator_id for this domain.',
          checkoutUrl: item.listingUrl || 'https://collaborator.pro/creator/catalog',
        });
        continue;
      }

      const addResp = await fetch('https://collaborator.pro/api/v2/public/cart/add', {
        method: 'POST',
        headers,
        body: JSON.stringify({ creator_id: creatorId }),
      });
      const addJson = parseJsonSafe(await addResp.text()) as {
        cart_item_id?: number;
      } | null;

      if (!addResp.ok || !addJson?.cart_item_id) {
        const errMsg = extractErrorMsg(addJson, `Collaborator cart/add HTTP ${addResp.status}`);
        results.push({
          cartItemId: item.id,
          domain: item.domain,
          platformId: item.platformId,
          platformName: item.platformName,
          orderType: item.orderType,
          price: item.price,
          currency: item.currency,
          status: addResp.status === 403 ? 'manual_checkout' : 'failed',
          message:
            addResp.status === 403
              ? `${errMsg} (Check confirmed email or customer role on Collaborator.pro)`
              : errMsg,
          checkoutUrl: item.listingUrl || 'https://collaborator.pro/cart',
        });
        continue;
      }

      const cartItemId = Number(addJson.cart_item_id);
      let articleId: number | null = null;
      let writingType: 'none' | 'owner' | 'copywriter' = 'owner';

      if (
        brief.writingMode === 'supply_article' &&
        brief.articleHtml.trim().length >= 100 &&
        brief.articleTitle.trim()
      ) {
        const slugBase = brief.articleTitle
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 80);
        const urlSlug = `${slugBase || 'guest-post'}-${Date.now().toString(36).slice(-4)}`;
        const htmlWithLink = brief.articleHtml.includes('<a ')
          ? brief.articleHtml
          : `${brief.articleHtml}<p>Recommended resource: <a href="${brief.targetUrl}">${brief.anchorText}</a>.</p>`;

        const artResp = await fetch('https://collaborator.pro/api/v2/public/article/create', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            project_id: projectId,
            title: brief.articleTitle.trim().slice(0, 255),
            url_slug: urlSlug,
            content_language: 'en',
            content_html: htmlWithLink,
          }),
        });
        const artJson = parseJsonSafe(await artResp.text()) as { id?: number } | null;
        if (artResp.ok && artJson?.id) {
          articleId = Number(artJson.id);
          writingType = 'none';
        }
      }

      const buildTaskDescription = () => {
        const parts = [
          brief.notes.trim(),
          item.orderType === 'link_insertion'
            ? 'Format: Link Insertion'
            : 'Format: Guest Post / Article Publication',
          item.orderType === 'link_insertion' && brief.linkingFromUrl.trim()
            ? `Insert link into existing page: ${brief.linkingFromUrl.trim()}`
            : '',
          brief.articleTitle.trim() ? `Suggested Title: ${brief.articleTitle.trim()}` : '',
        ].filter(Boolean);
        return (
          parts.join('\n').slice(0, 1950) ||
          `Please publish article referencing ${brief.anchorText} (${brief.targetUrl}).`
        );
      };

      const updateCart = async (wType: 'none' | 'owner' | 'copywriter') => {
        const body: Record<string, unknown> = {
          cart_item_id: cartItemId,
          project_id: projectId,
          writing_type: wType,
          anchors: [
            {
              anchor: brief.anchorText.trim().slice(0, 250),
              url: brief.targetUrl.trim(),
            },
          ],
        };
        if (folderId) body.folder_id = folderId;
        if (wType === 'none' && articleId) {
          body.article_id = articleId;
        } else {
          body.task_description = buildTaskDescription();
        }
        const upResp = await fetch('https://collaborator.pro/api/v2/public/cart/update', {
          method: 'PUT',
          headers,
          body: JSON.stringify(body),
        });
        const upJson = parseJsonSafe(await upResp.text());
        return { ok: upResp.ok, status: upResp.status, json: upJson };
      };

      let updateRes = await updateCart(writingType);
      if (!updateRes.ok && writingType === 'owner') {
        // Fallback to copywriter if site owner doesn't offer writing
        updateRes = await updateCart('copywriter');
      }

      if (!updateRes.ok) {
        results.push({
          cartItemId: item.id,
          domain: item.domain,
          platformId: item.platformId,
          platformName: item.platformName,
          orderType: item.orderType,
          price: item.price,
          currency: item.currency,
          status: 'in_cart',
          externalOrderId: `cart_${cartItemId}`,
          message: `Added to Collaborator cart (#${cartItemId}), needs manual task check: ${extractErrorMsg(
            updateRes.json,
            `HTTP ${updateRes.status}`
          )}`,
          checkoutUrl: 'https://collaborator.pro/cart',
        });
        continue;
      }

      const idx = results.length;
      results.push({
        cartItemId: item.id,
        domain: item.domain,
        platformId: item.platformId,
        platformName: item.platformName,
        orderType: item.orderType,
        price: item.price,
        currency: item.currency,
        status: 'in_cart',
        externalOrderId: `cart_${cartItemId}`,
        message: `Configured in Collaborator cart (#${cartItemId})`,
        checkoutUrl: 'https://collaborator.pro/cart',
      });
      preparedCartIds.push({ cartItemId, resultIndex: idx });
    } catch (err) {
      results.push({
        cartItemId: item.id,
        domain: item.domain,
        platformId: item.platformId,
        platformName: item.platformName,
        orderType: item.orderType,
        price: item.price,
        currency: item.currency,
        status: 'failed',
        message: err instanceof Error ? err.message : 'Collaborator order failed',
        checkoutUrl: 'https://collaborator.pro/cart',
      });
    }
  }

  if (brief.completeCheckout && preparedCartIds.length > 0) {
    try {
      const completeResp = await fetch('https://collaborator.pro/api/v2/public/cart/complete', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          cart_item_ids: preparedCartIds.map((x) => x.cartItemId),
        }),
      });
      const compJson = parseJsonSafe(await completeResp.text()) as {
        processed_deals?: Array<{ deal_id: number; cart_item_id: number; status?: string; price?: unknown }>;
        failed_deals?: Array<{ cart_item_id: number; reason?: string; message?: string }>;
      } | null;

      if (completeResp.ok && compJson) {
        for (const deal of compJson.processed_deals || []) {
          const hit = preparedCartIds.find((x) => x.cartItemId === deal.cart_item_id);
          if (hit) {
            results[hit.resultIndex] = {
              ...results[hit.resultIndex],
              status: 'submitted',
              externalOrderId: `deal_${deal.deal_id}`,
              message: `Order placed on Collaborator.pro! Deal #${deal.deal_id}`,
              checkoutUrl: 'https://collaborator.pro/deal',
            };
          }
        }
        for (const fail of compJson.failed_deals || []) {
          const hit = preparedCartIds.find((x) => x.cartItemId === fail.cart_item_id);
          if (hit) {
            results[hit.resultIndex] = {
              ...results[hit.resultIndex],
              status: 'in_cart',
              message: `In cart (#${fail.cart_item_id}), checkout not completed: ${
                fail.reason || fail.message || 'Check account balance'
              }`,
            };
          }
        }
      } else {
        const errMsg = extractErrorMsg(compJson, `Checkout HTTP ${completeResp.status}`);
        for (const p of preparedCartIds) {
          results[p.resultIndex] = {
            ...results[p.resultIndex],
            status: 'in_cart',
            message: `Ready in Collaborator cart (#${p.cartItemId}) — pay failed: ${errMsg}`,
          };
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Checkout error';
      for (const p of preparedCartIds) {
        results[p.resultIndex].message += ` (Checkout error: ${msg})`;
      }
    }
  }

  return results;
}

// 2. Growwer API v1 Order Engine (Project -> Resolve Media -> Estimate -> Place Order)
async function placeGrowwerOrders(
  apiKey: string,
  items: OrderCartItem[],
  brief: OrderBrief
): Promise<PlatformOrderItemResult[]> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    return items.map((it) => ({
      cartItemId: it.id,
      domain: it.domain,
      platformId: it.platformId,
      platformName: it.platformName,
      orderType: it.orderType,
      price: it.price,
      currency: it.currency,
      status: 'failed',
      message: 'Growwer API key is not configured.',
    }));
  }

  const headers = {
    Authorization: `Bearer ${cleanKey}`,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };

  let defaultProjectId = items.find((i) => i.remoteProjectId)?.remoteProjectId || '';
  if (!defaultProjectId) {
    try {
      const projResp = await fetch('https://tool.growwer.com/api/v1/projects', {
        method: 'GET',
        headers,
      });
      if (projResp.ok) {
        const pj = (await projResp.json()) as { items?: Array<{ id?: string }> };
        defaultProjectId = pj?.items?.[0]?.id || '';
      }
    } catch {
      // Handled below
    }
  }

  if (!defaultProjectId) {
    return items.map((it) => ({
      cartItemId: it.id,
      domain: it.domain,
      platformId: it.platformId,
      platformName: it.platformName,
      orderType: it.orderType,
      price: it.price,
      currency: it.currency,
      status: 'manual_checkout',
      message: 'Create 1 project in Growwer first to enable automated Growwer ordering.',
      checkoutUrl: 'https://tool.growwer.com',
    }));
  }

  const results: PlatformOrderItemResult[] = [];
  for (const item of items) {
    try {
      const projectId = item.remoteProjectId || defaultProjectId;
      let mediaId = item.remoteSiteId || '';

      if (!mediaId) {
        const mResp = await fetch(
          `https://tool.growwer.com/api/v1/projects/${encodeURIComponent(projectId)}/medias?perPage=100`,
          { method: 'GET', headers }
        );
        if (mResp.ok) {
          const mj = (await mResp.json()) as {
            items?: Array<{ id?: string; rootUrl?: string; domain?: string; url?: string }>;
          };
          const cleanDom = normalizeDomain(item.domain);
          const hit = (mj.items || []).find(
            (m) => normalizeDomain(String(m.rootUrl || m.domain || m.url || '')) === cleanDom
          );
          if (hit?.id) mediaId = String(hit.id);
        }
      }

      if (!mediaId) {
        results.push({
          cartItemId: item.id,
          domain: item.domain,
          platformId: item.platformId,
          platformName: item.platformName,
          orderType: item.orderType,
          price: item.price,
          currency: item.currency,
          status: 'manual_checkout',
          message: 'Could not match Growwer mediaId UUID for this domain.',
          checkoutUrl: 'https://tool.growwer.com',
        });
        continue;
      }

      const orderType = item.orderType === 'link_insertion' ? 'link_addition' : 'post';
      const briefing =
        orderType === 'link_addition'
          ? {
              linkingFrom:
                brief.linkingFromUrl.trim() || `https://${normalizeDomain(item.domain)}/`,
              link: {
                targetUrl: brief.targetUrl.trim(),
                anchor: brief.anchorText.trim(),
                type: 'dofollow',
              },
              additionalInfo: brief.notes.trim() || undefined,
            }
          : {
              links: [
                {
                  targetUrl: brief.targetUrl.trim(),
                  anchor: brief.anchorText.trim(),
                  type: 'dofollow',
                },
              ],
              title: brief.articleTitle.trim() || undefined,
              additionalInfo: brief.notes.trim() || undefined,
            };

      const estPayload = {
        type: orderType,
        projectId,
        mediaId,
        briefing,
      };

      const estResp = await fetch('https://tool.growwer.com/api/v1/orders/estimate', {
        method: 'POST',
        headers,
        body: JSON.stringify(estPayload),
      });
      const estJson = parseJsonSafe(await estResp.text()) as {
        price?: { amount?: number; currency?: string; amountDecimal?: string };
      } | null;

      if (!estResp.ok || !estJson?.price) {
        results.push({
          cartItemId: item.id,
          domain: item.domain,
          platformId: item.platformId,
          platformName: item.platformName,
          orderType: item.orderType,
          price: item.price,
          currency: item.currency,
          status: 'failed',
          message: extractErrorMsg(estJson, `Growwer estimate HTTP ${estResp.status}`),
          checkoutUrl: 'https://tool.growwer.com',
        });
        continue;
      }

      const estMajor = estJson.price.amountDecimal
        ? Number(estJson.price.amountDecimal)
        : Number(estJson.price.amount || 0) / 100;

      if (!brief.completeCheckout) {
        results.push({
          cartItemId: item.id,
          domain: item.domain,
          platformId: item.platformId,
          platformName: item.platformName,
          orderType: item.orderType,
          price: estMajor || item.price,
          currency: estJson.price.currency || item.currency,
          status: 'estimated',
          message: `Estimated on Growwer: ${estJson.price.currency || 'EUR'} ${estMajor.toFixed(
            2
          )} (Enable "Confirm & Pay Immediately" to submit order)`,
          checkoutUrl: 'https://tool.growwer.com',
        });
        continue;
      }

      const ordResp = await fetch('https://tool.growwer.com/api/v1/orders', {
        method: 'POST',
        headers: {
          ...headers,
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({
          ...estPayload,
          expectedPrice: {
            amount: estJson.price.amount,
            currency: estJson.price.currency || 'EUR',
          },
        }),
      });
      const ordJson = parseJsonSafe(await ordResp.text()) as {
        id?: string;
        orderId?: string;
      } | null;

      if (!ordResp.ok) {
        results.push({
          cartItemId: item.id,
          domain: item.domain,
          platformId: item.platformId,
          platformName: item.platformName,
          orderType: item.orderType,
          price: estMajor || item.price,
          currency: estJson.price.currency || item.currency,
          status: 'failed',
          message: extractErrorMsg(ordJson, `Growwer order HTTP ${ordResp.status}`),
          checkoutUrl: 'https://tool.growwer.com',
        });
        continue;
      }

      const createdId = ordJson?.id || ordJson?.orderId || '';
      results.push({
        cartItemId: item.id,
        domain: item.domain,
        platformId: item.platformId,
        platformName: item.platformName,
        orderType: item.orderType,
        price: estMajor || item.price,
        currency: estJson.price.currency || item.currency,
        status: 'submitted',
        externalOrderId: createdId ? String(createdId) : undefined,
        message: `Order placed on Growwer${createdId ? ` (#${createdId})` : ''}!`,
        checkoutUrl: 'https://tool.growwer.com',
      });
    } catch (err) {
      results.push({
        cartItemId: item.id,
        domain: item.domain,
        platformId: item.platformId,
        platformName: item.platformName,
        orderType: item.orderType,
        price: item.price,
        currency: item.currency,
        status: 'failed',
        message: err instanceof Error ? err.message : 'Growwer order error',
        checkoutUrl: 'https://tool.growwer.com',
      });
    }
  }

  return results;
}

// 3. Linkio MCP & Custom MCP JSON-RPC Dynamic Order Tool Executor
async function placeMcpOrders(params: {
  endpointUrl: string;
  apiKey: string;
  authScheme: 'bearer' | 'x_api_key';
  items: OrderCartItem[];
  brief: OrderBrief;
}): Promise<PlatformOrderItemResult[]> {
  const { endpointUrl, apiKey, authScheme, items, brief } = params;
  if (!isSafePublicHttpUrl(endpointUrl) || !apiKey.trim()) {
    return items.map((it) => ({
      cartItemId: it.id,
      domain: it.domain,
      platformId: it.platformId,
      platformName: it.platformName,
      orderType: it.orderType,
      price: it.price,
      currency: it.currency,
      status: 'manual_checkout',
      message: 'Valid public MCP endpoint & key required for automated ordering.',
      checkoutUrl: it.listingUrl || endpointUrl,
    }));
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (authScheme === 'x_api_key') headers['X-Api-Key'] = apiKey.trim();
  else headers['Authorization'] = `Bearer ${apiKey.trim()}`;

  try {
    const listResp = await fetch(endpointUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
        params: {},
      }),
    });
    const listJson = parseJsonSafe(await listResp.text()) as {
      result?: {
        tools?: Array<{
          name: string;
          inputSchema?: { properties?: Record<string, unknown> };
        }>;
      };
    } | null;

    const tools = listJson?.result?.tools || [];
    const orderTool =
      tools.find((t) =>
        /create_order|place_order|open_order|submit_order|add_to_cart|create_placement/i.test(
          t.name
        )
      ) ||
      tools.find((t) => /order|cart|checkout|purchase|buy/i.test(t.name));

    if (!orderTool) {
      return items.map((it) => ({
        cartItemId: it.id,
        domain: it.domain,
        platformId: it.platformId,
        platformName: it.platformName,
        orderType: it.orderType,
        price: it.price,
        currency: it.currency,
        status: 'manual_checkout',
        message: `${it.platformName} API key is read-only / did not expose an order tool — use Open Checkout with copied brief.`,
        checkoutUrl: it.listingUrl || 'https://www.linkio.com',
      }));
    }

    const propKeys = Object.keys(orderTool.inputSchema?.properties || {});
    const results: PlatformOrderItemResult[] = [];

    for (const item of items) {
      const args: Record<string, unknown> = {};
      const setIfKey = (candidates: string[], val: unknown) => {
        if (val === undefined || val === '') return;
        for (const c of candidates) {
          if (propKeys.includes(c)) {
            args[c] = val;
            return;
          }
        }
      };

      setIfKey(['domain', 'site_domain', 'website', 'site'], item.domain);
      setIfKey(['site_id', 'website_id', 'offering_id', 'media_id', 'id'], item.remoteSiteId);
      setIfKey(['target_url', 'targetUrl', 'url', 'client_url'], brief.targetUrl.trim());
      setIfKey(['anchor', 'anchor_text', 'anchorText'], brief.anchorText.trim());
      setIfKey(
        ['order_type', 'type', 'placement_type', 'offering_type'],
        item.orderType
      );
      setIfKey(['title', 'article_title'], brief.articleTitle.trim());
      setIfKey(['content', 'article', 'content_html', 'body'], brief.articleHtml.trim());
      setIfKey(
        ['notes', 'instructions', 'brief', 'task_description', 'additional_info'],
        brief.notes.trim()
      );
      setIfKey(['linking_from', 'existing_url', 'post_url'], brief.linkingFromUrl.trim());
      setIfKey(['confirm', 'complete_checkout', 'auto_pay'], brief.completeCheckout);
      if (propKeys.includes('dry_run')) args.dry_run = !brief.completeCheckout;

      try {
        const callResp = await fetch(endpointUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 2,
            method: 'tools/call',
            params: { name: orderTool.name, arguments: args },
          }),
        });
        const callText = await callResp.text();
        const callJson = parseJsonSafe(callText) as {
          error?: { message?: string };
          result?: { isError?: boolean; content?: Array<{ text?: string }> };
        } | null;

        if (!callResp.ok || callJson?.error || callJson?.result?.isError) {
          const msg =
            callJson?.error?.message ||
            callJson?.result?.content?.map((c) => c.text).join(' ') ||
            `MCP order error (${callResp.status})`;
          results.push({
            cartItemId: item.id,
            domain: item.domain,
            platformId: item.platformId,
            platformName: item.platformName,
            orderType: item.orderType,
            price: item.price,
            currency: item.currency,
            status: 'failed',
            message: String(msg).slice(0, 240),
            checkoutUrl: item.listingUrl,
          });
          continue;
        }

        const replyText =
          callJson?.result?.content?.map((c) => c.text).join(' ') || 'Executed MCP order tool';
        const idMatch = replyText.match(/"?(?:order_id|orderId|id|deal_id)"?\s*[:=]\s*"?([A-Za-z0-9_-]+)/i);

        results.push({
          cartItemId: item.id,
          domain: item.domain,
          platformId: item.platformId,
          platformName: item.platformName,
          orderType: item.orderType,
          price: item.price,
          currency: item.currency,
          status: brief.completeCheckout ? 'submitted' : 'in_cart',
          externalOrderId: idMatch?.[1],
          message: `${orderTool.name}: ${replyText.slice(0, 180)}`,
          checkoutUrl: item.listingUrl,
        });
      } catch (err) {
        results.push({
          cartItemId: item.id,
          domain: item.domain,
          platformId: item.platformId,
          platformName: item.platformName,
          orderType: item.orderType,
          price: item.price,
          currency: item.currency,
          status: 'failed',
          message: err instanceof Error ? err.message : 'MCP order request failed',
          checkoutUrl: item.listingUrl,
        });
      }
    }

    return results;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'MCP connection failed';
    return items.map((it) => ({
      cartItemId: it.id,
      domain: it.domain,
      platformId: it.platformId,
      platformName: it.platformName,
      orderType: it.orderType,
      price: it.price,
      currency: it.currency,
      status: 'failed',
      message: msg,
      checkoutUrl: it.listingUrl,
    }));
  }
}

// 4. Custom REST Order Executor (for user-added REST platforms with orderEndpointUrl)
async function placeCustomRestOrders(params: {
  cfg: CustomLookupApiConfig;
  items: OrderCartItem[];
  brief: OrderBrief;
}): Promise<PlatformOrderItemResult[]> {
  const { cfg, items, brief } = params;
  const orderUrl = (cfg.orderEndpointUrl || '').trim();
  const portalFallback = cfg.websiteUrl?.trim() || cfg.endpointUrl?.trim() || '';

  if (!orderUrl || !isSafePublicHttpUrl(orderUrl)) {
    return items.map((it) => ({
      cartItemId: it.id,
      domain: it.domain,
      platformId: it.platformId,
      platformName: it.platformName,
      orderType: it.orderType,
      price: it.price,
      currency: it.currency,
      status: 'manual_checkout',
      message: `${cfg.name} has no Order POST API URL configured — use Open Platform with your brief copied.`,
      checkoutUrl: it.listingUrl || portalFallback || undefined,
    }));
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  if (cfg.apiKey?.trim()) {
    if (cfg.authScheme === 'x_api_key') headers['X-Api-Key'] = cfg.apiKey.trim();
    else headers['Authorization'] = `Bearer ${cfg.apiKey.trim()}`;
  }

  const results: PlatformOrderItemResult[] = [];
  for (const item of items) {
    try {
      const resp = await fetch(orderUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          domain: item.domain,
          orderType: item.orderType,
          price: item.price,
          currency: item.currency,
          remoteSiteId: item.remoteSiteId,
          targetUrl: brief.targetUrl.trim(),
          anchorText: brief.anchorText.trim(),
          articleTitle: brief.articleTitle.trim() || undefined,
          articleHtml:
            brief.writingMode === 'supply_article' && brief.articleHtml.trim()
              ? brief.articleHtml.trim()
              : undefined,
          linkingFromUrl: brief.linkingFromUrl.trim() || undefined,
          notes: brief.notes.trim() || undefined,
          completeCheckout: brief.completeCheckout,
        }),
      });
      const text = await resp.text();
      const json = parseJsonSafe(text) as Record<string, unknown> | null;
      if (!resp.ok) {
        results.push({
          cartItemId: item.id,
          domain: item.domain,
          platformId: item.platformId,
          platformName: item.platformName,
          orderType: item.orderType,
          price: item.price,
          currency: item.currency,
          status: 'failed',
          message: extractErrorMsg(json, `${cfg.name} Order HTTP ${resp.status}`),
          checkoutUrl: itUrl(item, portalFallback),
        });
        continue;
      }

      const extId =
        json?.orderId ||
        json?.order_id ||
        json?.deal_id ||
        json?.id ||
        (json?.data && typeof json.data === 'object'
          ? (json.data as Record<string, unknown>).id
          : undefined);
      const checkoutUrl =
        (typeof json?.checkoutUrl === 'string' && json.checkoutUrl) ||
        (typeof json?.url === 'string' && json.url) ||
        itUrl(item, portalFallback);

      results.push({
        cartItemId: item.id,
        domain: item.domain,
        platformId: item.platformId,
        platformName: item.platformName,
        orderType: item.orderType,
        price: item.price,
        currency: item.currency,
        status: brief.completeCheckout ? 'submitted' : 'in_cart',
        externalOrderId: extId != null ? String(extId) : undefined,
        message:
          (typeof json?.message === 'string' && json.message) ||
          `Submitted order to ${cfg.name}${extId ? ` (#${extId})` : ''}`,
        checkoutUrl,
      });
    } catch (err) {
      results.push({
        cartItemId: item.id,
        domain: item.domain,
        platformId: item.platformId,
        platformName: item.platformName,
        orderType: item.orderType,
        price: item.price,
        currency: item.currency,
        status: 'failed',
        message: err instanceof Error ? err.message : `${cfg.name} order request failed`,
        checkoutUrl: itUrl(item, portalFallback),
      });
    }
  }
  return results;
}

function itUrl(item: OrderCartItem, fallback?: string): string | undefined {
  return item.listingUrl || (fallback && /^https?:\/\//i.test(fallback) ? fallback : undefined);
}

export interface UserPlatformSummary {
  id: string;
  slug: string;
  name: string;
  mode?: string;
  mySitesUrl?: string;
  addSiteUrl?: string;
  knownExistingDomainsCount?: number;
}

function derivePortalOrigin(url?: string): string {
  if (!url) return '';
  try {
    const parsed = new URL(url.trim());
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return '';
  }
}

function resolveBuiltinSlug(platformId: string, platformMeta?: UserPlatformSummary): string | null {
  const candidates = [platformId, platformMeta?.slug || '', platformMeta?.name || '']
    .map((s) => s.toLowerCase().trim())
    .filter(Boolean);
  for (const c of candidates) {
    if (c === 'collaborator' || c.includes('collaborator')) return 'collaborator';
    if (c === 'growwer' || c.includes('growwer')) return 'growwer';
    if (c === 'linkio' || c.includes('linkio')) return 'linkio';
    if (c === 'linkwatcher' || c.includes('linkwatcher')) return 'linkwatcher';
  }
  return null;
}

async function placeLinkioFullApiOrders(
  apiKey: string,
  accessMode: 'full_api' | 'mcp' | undefined,
  items: OrderCartItem[],
  brief: OrderBrief
): Promise<PlatformOrderItemResult[]> {
  const cleanKey = apiKey.trim();
  const useFullApi = accessMode === 'full_api' || (accessMode !== 'mcp' && cleanKey.startsWith('acc_'));

  const mcpResults = await placeMcpOrders({
    endpointUrl: 'https://mcp.linkio.com/mcp',
    apiKey: cleanKey,
    authScheme: 'bearer',
    items,
    brief,
  });

  if (!useFullApi) {
    return mcpResults;
  }

  const needsRestFallback = mcpResults.filter(
    (r) => r.status === 'manual_checkout' || r.status === 'failed'
  );
  if (needsRestFallback.length === 0) {
    return mcpResults;
  }

  const restHeaders = {
    Authorization: `Bearer ${cleanKey}`,
    'X-API-Key': cleanKey,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };

  const resultMap = new Map<string, PlatformOrderItemResult>();
  for (const r of mcpResults) resultMap.set(r.cartItemId, r);

  for (const item of items) {
    const prev = resultMap.get(item.id);
    if (prev && prev.status !== 'manual_checkout' && prev.status !== 'failed') continue;

    const restCandidates = [
      'https://www.linkio.com/api/orders',
      'https://www.linkio.com/api/workflows',
    ];
    let placed: PlatformOrderItemResult | null = null;

    for (const url of restCandidates) {
      try {
        const resp = await fetch(url, {
          method: 'POST',
          headers: restHeaders,
          body: JSON.stringify({
            domain: item.domain,
            website_id: item.remoteSiteId || undefined,
            offering_id: item.remoteSiteId || undefined,
            type: item.orderType,
            order_type: item.orderType,
            price: item.price,
            currency: item.currency,
            target_url: brief.targetUrl.trim(),
            anchor_text: brief.anchorText.trim(),
            title: brief.articleTitle.trim() || undefined,
            content:
              brief.writingMode === 'supply_article' && brief.articleHtml.trim()
                ? brief.articleHtml.trim()
                : undefined,
            linking_from: brief.linkingFromUrl.trim() || undefined,
            notes: brief.notes.trim() || undefined,
            confirm: brief.completeCheckout,
          }),
        });
        const text = await resp.text();
        const json = parseJsonSafe(text) as Record<string, unknown> | null;
        if (!resp.ok) continue;

        const extId =
          json?.order_id ||
          json?.orderId ||
          json?.workflow_id ||
          json?.id ||
          (json?.data && typeof json.data === 'object'
            ? (json.data as Record<string, unknown>).id
            : undefined);

        placed = {
          cartItemId: item.id,
          domain: item.domain,
          platformId: item.platformId,
          platformName: item.platformName,
          orderType: item.orderType,
          price: item.price,
          currency: item.currency,
          status: brief.completeCheckout ? 'submitted' : 'in_cart',
          externalOrderId: extId != null ? String(extId) : undefined,
          message:
            (typeof json?.message === 'string' && json.message) ||
            `Submitted via Link.io Full Access API${extId ? ` (#${extId})` : ''}`,
          checkoutUrl: item.listingUrl || 'https://app.linkio.com',
        };
        break;
      } catch {
        // Try next Link.io REST order endpoint
      }
    }

    if (placed) {
      resultMap.set(item.id, placed);
    } else if (prev) {
      resultMap.set(item.id, {
        ...prev,
        message: `${prev.message} (Tried Link.io MCP + Full REST API)`,
        checkoutUrl: item.listingUrl || 'https://app.linkio.com',
      });
    }
  }

  return items.map((it) => resultMap.get(it.id)!);
}

export async function placeMultiPlatformOrders(params: {
  brief: OrderBrief & { orderTypeSummary?: string };
  items: OrderCartItem[];
  platforms?: UserPlatformSummary[];
  secrets: {
    collaboratorApiKey?: string;
    linkioApiKey?: string;
    linkioAccessMode?: 'full_api' | 'mcp';
    growwerApiKey?: string;
    linkwatcherApiKey?: string;
    customLookupApis?: CustomLookupApiConfig[];
  };
}): Promise<PlatformOrderItemResult[]> {
  const { brief, items, secrets, platforms = [] } = params;
  if (!Array.isArray(items) || items.length === 0) return [];

  const grouped = new Map<string, OrderCartItem[]>();
  for (const it of items.slice(0, 50)) {
    const list = grouped.get(it.platformId) || [];
    list.push(it);
    grouped.set(it.platformId, list);
  }

  const tasks: Array<Promise<PlatformOrderItemResult[]>> = [];

  for (const [platformId, groupItems] of grouped.entries()) {
    const platMeta = platforms.find((p) => p.id === platformId || p.slug === platformId);
    const custom = (secrets.customLookupApis || []).find(
      (c) =>
        c.id === platformId ||
        c.platformId === platformId ||
        (platMeta && (c.platformId === platMeta.id || c.name.toLowerCase() === platMeta.name.toLowerCase()))
    );
    const builtin = resolveBuiltinSlug(platformId, platMeta);

    if (builtin === 'collaborator' && secrets.collaboratorApiKey?.trim()) {
      tasks.push(
        placeCollaboratorOrders(secrets.collaboratorApiKey || '', groupItems, brief)
      );
    } else if (builtin === 'growwer' && secrets.growwerApiKey?.trim()) {
      tasks.push(placeGrowwerOrders(secrets.growwerApiKey || '', groupItems, brief));
    } else if (builtin === 'linkio' && secrets.linkioApiKey?.trim()) {
      tasks.push(
        placeLinkioFullApiOrders(
          secrets.linkioApiKey || '',
          secrets.linkioAccessMode,
          groupItems,
          brief
        )
      );
    } else if (builtin === 'linkwatcher' && secrets.linkwatcherApiKey?.trim()) {
      tasks.push(
        placeMcpOrders({
          endpointUrl: 'https://app.linkwatcher.io/mcp',
          apiKey: secrets.linkwatcherApiKey || '',
          authScheme: 'bearer',
          items: groupItems,
          brief,
        })
      );
    } else if (custom && custom.protocol === 'mcp') {
      tasks.push(
        placeMcpOrders({
          endpointUrl: custom.endpointUrl,
          apiKey: custom.apiKey,
          authScheme: custom.authScheme || 'bearer',
          items: groupItems,
          brief,
        })
      );
    } else if (custom && (custom.protocol === 'rest_get' || custom.protocol === 'full_api')) {
      tasks.push(
        placeCustomRestOrders({
          cfg: custom,
          items: groupItems,
          brief,
        })
      );
    } else if (builtin === 'collaborator') {
      tasks.push(placeCollaboratorOrders('', groupItems, brief));
    } else if (builtin === 'growwer') {
      tasks.push(placeGrowwerOrders('', groupItems, brief));
    } else if (builtin === 'linkio') {
      tasks.push(
        Promise.resolve(
          groupItems.map((it) => ({
            cartItemId: it.id,
            domain: it.domain,
            platformId: it.platformId,
            platformName: it.platformName,
            orderType: it.orderType,
            price: it.price,
            currency: it.currency,
            status: 'manual_checkout' as const,
            message: 'Linkio API key not configured — open Linkio dashboard with brief copied.',
            checkoutUrl: it.listingUrl || 'https://app.linkio.com',
          }))
        )
      );
    } else {
      const portalFallback =
        platMeta?.mySitesUrl ||
        platMeta?.addSiteUrl ||
        custom?.websiteUrl ||
        custom?.endpointUrl ||
        '';
      tasks.push(
        Promise.resolve(
          groupItems.map((it) => ({
            cartItemId: it.id,
            domain: it.domain,
            platformId: it.platformId,
            platformName: it.platformName,
            orderType: it.orderType,
            price: it.price,
            currency: it.currency,
            status: 'manual_checkout' as const,
            message: `${it.platformName}: ready for website checkout — click Open Platform with your brief copied (add an MCP or Order REST API if ${it.platformName} offers one).`,
            checkoutUrl: it.listingUrl || derivePortalOrigin(portalFallback) || portalFallback || undefined,
          }))
        )
      );
    }
  }

  const settled = await Promise.all(tasks);
  const byId = new Map<string, PlatformOrderItemResult>();
  for (const list of settled) {
    for (const r of list) byId.set(r.cartItemId, r);
  }

  return items.slice(0, 50).map(
    (it) =>
      byId.get(it.id) || {
        cartItemId: it.id,
        domain: it.domain,
        platformId: it.platformId,
        platformName: it.platformName,
        orderType: it.orderType,
        price: it.price,
        currency: it.currency,
        status: 'failed',
        message: 'Order task did not complete.',
      }
  );
}

// =========================================================================
// LIVE PLATFORM & ORDER DETAILS INSPECTOR (Deals, Status, Balance, Cart, Tools)
// =========================================================================

function extractGenericOrders(
  payload: unknown,
  filterDomain?: string,
  filterOrderId?: string,
  depth = 0
): PlatformOrderDetailItem[] {
  if (depth > 5 || payload == null) return [];
  const items: PlatformOrderDetailItem[] = [];
  const normFilterDom = filterDomain ? normalizeDomain(filterDomain) : '';
  const normOrderId = filterOrderId ? filterOrderId.trim().toLowerCase() : '';

  const inspectObj = (obj: Record<string, unknown>) => {
    const rawId = obj.id ?? obj.order_id ?? obj.orderId ?? obj.deal_id ?? obj.dealId;
    const rawStatus = obj.status ?? obj.state ?? obj.order_status ?? obj.deal_status;
    const rawDom =
      obj.domain ??
      obj.site_domain ??
      obj.creator_name ??
      obj.mediaDomain ??
      obj.media_domain ??
      obj.website ??
      obj.rootUrl ??
      obj.root_url ??
      (obj.creator && typeof obj.creator === 'object'
        ? (obj.creator as Record<string, unknown>).name
        : undefined) ??
      (obj.media && typeof obj.media === 'object'
        ? (obj.media as Record<string, unknown>).rootUrl ||
          (obj.media as Record<string, unknown>).domain
        : undefined);

    if (rawId == null && !rawStatus && !rawDom) return;
    if (!rawStatus && !obj.url_of_published_article && !obj.published_url && !obj.targetUrl && !obj.anchors) {
      return;
    }

    const domStr = typeof rawDom === 'string' ? normalizeDomain(rawDom) || rawDom : '';
    const idStr = rawId != null ? String(rawId) : '';
    if (normFilterDom && domStr && !domStr.toLowerCase().includes(normFilterDom)) return;
    if (normOrderId && idStr && !idStr.toLowerCase().includes(normOrderId)) return;

    const rawPrice = obj.price ?? obj.amount ?? obj.total ?? obj.cost;
    let priceVal: number | undefined;
    let currencyVal: string | undefined;
    if (typeof rawPrice === 'number') {
      priceVal = rawPrice;
    } else if (typeof rawPrice === 'string') {
      const n = Number(rawPrice.replace(/[^0-9.-]/g, ''));
      if (Number.isFinite(n)) priceVal = n;
    } else if (rawPrice && typeof rawPrice === 'object') {
      const po = rawPrice as { amount?: unknown; amountDecimal?: unknown; currency?: unknown };
      if (po.amountDecimal != null) priceVal = Number(po.amountDecimal);
      else if (po.amount != null) {
        const num = Number(po.amount);
        priceVal = num > 1000 ? num / 100 : num;
      }
      if (typeof po.currency === 'string') currencyVal = po.currency.toUpperCase();
    }

    const publishedUrl =
      (typeof obj.url_of_published_article === 'string' && obj.url_of_published_article) ||
      (typeof obj.published_url === 'string' && obj.published_url) ||
      (typeof obj.publishedUrl === 'string' && obj.publishedUrl) ||
      (typeof obj.live_url === 'string' && obj.live_url) ||
      undefined;

    const anchorText =
      (typeof obj.anchor === 'string' && obj.anchor) ||
      (typeof obj.anchorText === 'string' && obj.anchorText) ||
      (Array.isArray(obj.anchors) && obj.anchors[0] && typeof obj.anchors[0] === 'object'
        ? String((obj.anchors[0] as { anchor?: unknown }).anchor || '')
        : undefined);

    const targetUrl =
      (typeof obj.targetUrl === 'string' && obj.targetUrl) ||
      (typeof obj.target_url === 'string' && obj.target_url) ||
      (Array.isArray(obj.anchors) && obj.anchors[0] && typeof obj.anchors[0] === 'object'
        ? String((obj.anchors[0] as { url?: unknown }).url || '')
        : undefined);

    const createdAt =
      (typeof obj.created_at === 'string' && obj.created_at) ||
      (typeof obj.createdAt === 'string' && obj.createdAt) ||
      (typeof obj.date === 'string' && obj.date) ||
      undefined;

    items.push({
      id: idStr || `row_${items.length + 1}`,
      domain: domStr || '—',
      status: rawStatus ? String(rawStatus) : 'active',
      price: priceVal && Number.isFinite(priceVal) ? Math.round(priceVal * 100) / 100 : undefined,
      currency:
        currencyVal ||
        (typeof obj.currency === 'string' ? obj.currency.toUpperCase() : undefined),
      publishedUrl,
      anchorText: anchorText || undefined,
      targetUrl: targetUrl || undefined,
      createdAt,
    });
  };

  if (Array.isArray(payload)) {
    for (const el of payload) {
      if (el && typeof el === 'object' && !Array.isArray(el)) {
        inspectObj(el as Record<string, unknown>);
      }
      items.push(...extractGenericOrders(el, filterDomain, filterOrderId, depth + 1));
    }
  } else if (typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    inspectObj(obj);
    for (const v of Object.values(obj)) {
      if (v && typeof v === 'object') {
        items.push(...extractGenericOrders(v, filterDomain, filterOrderId, depth + 1));
      }
    }
  }

  const dedup = new Map<string, PlatformOrderDetailItem>();
  for (const o of items) {
    const key = `${o.id}_${o.domain}`;
    if (!dedup.has(key)) dedup.set(key, o);
  }
  return Array.from(dedup.values()).slice(0, 40);
}

async function fetchCollaboratorDetails(
  apiKey: string,
  filterDomain?: string,
  filterOrderId?: string
): Promise<PlatformLiveDetailsResult> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    return {
      platformId: 'collaborator',
      platformName: 'Collaborator.pro',
      ok: false,
      sourceType: 'api',
      summary: 'Collaborator.pro API key not configured.',
      portalUrl: 'https://collaborator.pro/deal',
      orders: [],
    };
  }
  const headers = { 'X-Api-Key': cleanKey, Accept: 'application/json' };

  try {
    const [capRes, projRes, cartRes, dealRes] = await Promise.all([
      fetch('https://collaborator.pro/api/v2/public/me/capabilities', { headers }),
      fetch('https://collaborator.pro/api/v2/public/project/list', { headers }),
      fetch('https://collaborator.pro/api/v2/public/cart/list', { headers }),
      fetch('https://collaborator.pro/api/v2/public/deal/list?per_page=25', { headers }),
    ]);

    const capJson = (parseJsonSafe(await capRes.text()) || {}) as {
      account_role?: string;
      tools?: string[];
      detail?: string;
      title?: string;
    };
    if (!capRes.ok) {
      return {
        platformId: 'collaborator',
        platformName: 'Collaborator.pro',
        ok: false,
        sourceType: 'api',
        summary: capJson.detail || capJson.title || `HTTP ${capRes.status}`,
        portalUrl: 'https://collaborator.pro/deal',
        orders: [],
      };
    }

    const projJson = projRes.ok ? (parseJsonSafe(await projRes.text()) as { items?: unknown[] }) : null;
    const cartJson = cartRes.ok ? (parseJsonSafe(await cartRes.text()) as { items?: unknown[] }) : null;
    const dealJson = dealRes.ok
      ? (parseJsonSafe(await dealRes.text()) as { items?: Array<Record<string, unknown>> })
      : null;

    const rawDeals = Array.isArray(dealJson?.items) ? dealJson.items : [];
    const normDom = filterDomain ? normalizeDomain(filterDomain) : '';
    const normOrd = filterOrderId ? filterOrderId.replace(/^deal_|^cart_/i, '').toLowerCase() : '';

    const orders: PlatformOrderDetailItem[] = [];
    for (const d of rawDeals) {
      const idStr = d.id != null ? String(d.id) : '';
      const creatorName =
        (typeof d.creator_name === 'string' && d.creator_name) ||
        (d.creator && typeof d.creator === 'object'
          ? String((d.creator as { name?: unknown }).name || '')
          : '') ||
        (typeof d.domain === 'string' && d.domain) ||
        '—';
      const cleanDom = normalizeDomain(creatorName) || creatorName;
      if (normDom && !cleanDom.toLowerCase().includes(normDom)) continue;
      if (normOrd && !idStr.toLowerCase().includes(normOrd)) continue;

      const priceObj = d.price as { amount?: unknown; currency?: unknown } | undefined;
      const priceNum =
        typeof priceObj === 'object' && priceObj?.amount != null
          ? Number(priceObj.amount)
          : typeof d.price === 'number'
            ? d.price
            : undefined;
      const firstAnchor =
        Array.isArray(d.anchors) && d.anchors[0] && typeof d.anchors[0] === 'object'
          ? (d.anchors[0] as { anchor?: unknown; url?: unknown })
          : undefined;

      orders.push({
        id: `deal_${idStr}`,
        domain: cleanDom,
        status: String(d.status || 'active'),
        price: priceNum && Number.isFinite(priceNum) ? priceNum : undefined,
        currency:
          (typeof priceObj === 'object' && typeof priceObj?.currency === 'string'
            ? priceObj.currency
            : undefined) || 'USD',
        publishedUrl:
          typeof d.url_of_published_article === 'string' && d.url_of_published_article
            ? d.url_of_published_article
            : undefined,
        anchorText: firstAnchor?.anchor ? String(firstAnchor.anchor) : undefined,
        targetUrl: firstAnchor?.url ? String(firstAnchor.url) : undefined,
        createdAt: typeof d.created_at === 'string' ? d.created_at : undefined,
      });
    }

    const projectsCount = Array.isArray(projJson?.items) ? projJson.items.length : 0;
    const cartCount = Array.isArray(cartJson?.items) ? cartJson.items.length : 0;

    return {
      platformId: 'collaborator',
      platformName: 'Collaborator.pro',
      ok: true,
      sourceType: 'api',
      summary: `Connected (${capJson.account_role || 'customer'}) · ${orders.length} deal(s) · ${cartCount} in cart · ${projectsCount} project(s)`,
      accountInfo: `Role: ${capJson.account_role || 'customer'}`,
      projectsCount,
      cartCount,
      availableTools: Array.isArray(capJson.tools) ? capJson.tools : [],
      portalUrl: 'https://collaborator.pro/deal',
      orders,
    };
  } catch (err) {
    return {
      platformId: 'collaborator',
      platformName: 'Collaborator.pro',
      ok: false,
      sourceType: 'api',
      summary: err instanceof Error ? err.message : 'Collaborator details check failed',
      portalUrl: 'https://collaborator.pro/deal',
      orders: [],
    };
  }
}

async function fetchGrowwerDetails(
  apiKey: string,
  filterDomain?: string,
  filterOrderId?: string
): Promise<PlatformLiveDetailsResult> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    return {
      platformId: 'growwer',
      platformName: 'Growwer',
      ok: false,
      sourceType: 'api',
      summary: 'Growwer API key not configured.',
      portalUrl: 'https://tool.growwer.com',
      orders: [],
    };
  }
  const headers = { Authorization: `Bearer ${cleanKey}`, Accept: 'application/json' };

  try {
    const [meRes, projRes, ordRes] = await Promise.all([
      fetch('https://tool.growwer.com/api/v1/me', { headers }),
      fetch('https://tool.growwer.com/api/v1/projects', { headers }),
      fetch('https://tool.growwer.com/api/v1/orders?perPage=30', { headers }),
    ]);

    const meJson = meRes.ok ? (parseJsonSafe(await meRes.text()) as Record<string, unknown>) : null;
    if (!meRes.ok && !projRes.ok) {
      return {
        platformId: 'growwer',
        platformName: 'Growwer',
        ok: false,
        sourceType: 'api',
        summary: `Growwer API HTTP ${meRes.status}`,
        portalUrl: 'https://tool.growwer.com',
        orders: [],
      };
    }

    const projJson = projRes.ok ? (parseJsonSafe(await projRes.text()) as { items?: unknown[] }) : null;
    const ordJson = ordRes.ok ? parseJsonSafe(await ordRes.text()) : null;
    const orders = extractGenericOrders(ordJson, filterDomain, filterOrderId);

    const balanceObj = meJson?.balance as { amount?: unknown; amountDecimal?: unknown; currency?: unknown } | undefined;
    const balanceText =
      balanceObj && (balanceObj.amountDecimal != null || balanceObj.amount != null)
        ? `${balanceObj.currency || 'EUR'} ${
            balanceObj.amountDecimal ?? (Number(balanceObj.amount || 0) / 100).toFixed(2)
          }`
        : undefined;
    const email = typeof meJson?.email === 'string' ? meJson.email : typeof meJson?.name === 'string' ? meJson.name : '';

    return {
      platformId: 'growwer',
      platformName: 'Growwer',
      ok: true,
      sourceType: 'api',
      summary: `Connected · ${orders.length} order(s) · ${
        Array.isArray(projJson?.items) ? projJson.items.length : 0
      } project(s)`,
      accountInfo: email || undefined,
      balanceText,
      projectsCount: Array.isArray(projJson?.items) ? projJson.items.length : 0,
      portalUrl: 'https://tool.growwer.com',
      orders,
    };
  } catch (err) {
    return {
      platformId: 'growwer',
      platformName: 'Growwer',
      ok: false,
      sourceType: 'api',
      summary: err instanceof Error ? err.message : 'Growwer details check failed',
      portalUrl: 'https://tool.growwer.com',
      orders: [],
    };
  }
}

async function fetchMcpDetails(params: {
  platformId: string;
  platformName: string;
  endpointUrl: string;
  apiKey: string;
  authScheme: 'bearer' | 'x_api_key';
  portalUrl?: string;
  filterDomain?: string;
  filterOrderId?: string;
}): Promise<PlatformLiveDetailsResult> {
  const { platformId, platformName, endpointUrl, apiKey, authScheme, portalUrl, filterDomain, filterOrderId } =
    params;

  if (!isSafePublicHttpUrl(endpointUrl)) {
    return {
      platformId,
      platformName,
      ok: false,
      sourceType: 'mcp',
      summary: 'Valid public MCP endpoint URL required.',
      portalUrl,
      orders: [],
    };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (apiKey.trim()) {
    if (authScheme === 'x_api_key') headers['X-Api-Key'] = apiKey.trim();
    else headers['Authorization'] = `Bearer ${apiKey.trim()}`;
  }

  try {
    const listResp = await fetch(endpointUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    const listText = await listResp.text();
    if (!listResp.ok) {
      return {
        platformId,
        platformName,
        ok: false,
        sourceType: 'mcp',
        summary: `MCP HTTP ${listResp.status}`,
        portalUrl,
        orders: [],
      };
    }

    const listJson = parseJsonSafe(listText) as {
      result?: {
        tools?: Array<{
          name: string;
          inputSchema?: { properties?: Record<string, unknown> };
        }>;
      };
    } | null;
    const tools = listJson?.result?.tools || [];
    const toolNames = tools.map((t) => t.name);

    const orderTool =
      tools.find((t) => /list_orders|get_orders|get_order|list_deals|get_deals|my_orders/i.test(t.name)) ||
      tools.find((t) => /order|deal|purchase|campaign/i.test(t.name) && !/create|place|cancel|delete/i.test(t.name));

    const accountTool = tools.find((t) => /account|profile|balance|wallet|me|projects/i.test(t.name));

    let orders: PlatformOrderDetailItem[] = [];
    let accountInfo = '';

    if (orderTool) {
      const props = Object.keys(orderTool.inputSchema?.properties || {});
      const args: Record<string, unknown> = {};
      if (filterOrderId && props.some((p) => /order_id|orderId|id/i.test(p))) {
        const key = props.find((p) => /order_id|orderId|id/i.test(p))!;
        args[key] = filterOrderId;
      }
      if (filterDomain && props.some((p) => /domain|query|search/i.test(p))) {
        const key = props.find((p) => /domain|query|search/i.test(p))!;
        args[key] = filterDomain;
      }
      const callResp = await fetch(endpointUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: orderTool.name, arguments: args },
        }),
      });
      if (callResp.ok) {
        const callJson = parseJsonSafe(await callResp.text()) as {
          result?: { content?: Array<{ text?: string }> };
        } | null;
        const txt = callJson?.result?.content?.map((c) => c.text).join('\n') || '';
        const parsed = parseJsonSafe(txt);
        orders = extractGenericOrders(parsed ?? callJson, filterDomain, filterOrderId);
      }
    }

    if (accountTool) {
      const accResp = await fetch(endpointUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: { name: accountTool.name, arguments: {} },
        }),
      });
      if (accResp.ok) {
        const accJson = parseJsonSafe(await accResp.text()) as {
          result?: { content?: Array<{ text?: string }> };
        } | null;
        accountInfo = (accJson?.result?.content?.map((c) => c.text).join(' ') || '').slice(0, 160);
      }
    }

    return {
      platformId,
      platformName,
      ok: true,
      sourceType: 'mcp',
      summary: `MCP Connected (${toolNames.length} tools) · ${orders.length} order(s) fetched`,
      accountInfo: accountInfo || undefined,
      availableTools: toolNames,
      portalUrl,
      orders,
    };
  } catch (err) {
    return {
      platformId,
      platformName,
      ok: false,
      sourceType: 'mcp',
      summary: err instanceof Error ? err.message : 'MCP details check failed',
      portalUrl,
      orders: [],
    };
  }
}

async function fetchCustomRestDetails(params: {
  cfg: CustomLookupApiConfig;
  filterDomain?: string;
  filterOrderId?: string;
}): Promise<PlatformLiveDetailsResult> {
  const { cfg, filterDomain, filterOrderId } = params;
  const targetBase = (cfg.detailsEndpointUrl || cfg.endpointUrl || '').trim();
  const portalUrl = cfg.websiteUrl?.trim() || derivePortalOrigin(targetBase) || undefined;

  if (!targetBase || !isSafePublicHttpUrl(targetBase)) {
    return {
      platformId: cfg.id,
      platformName: cfg.name,
      ok: false,
      sourceType: 'rest',
      summary: 'Valid Details/Catalog GET URL required.',
      portalUrl,
      orders: [],
    };
  }

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (cfg.apiKey?.trim()) {
    if (cfg.authScheme === 'x_api_key') headers['X-Api-Key'] = cfg.apiKey.trim();
    else headers['Authorization'] = `Bearer ${cfg.apiKey.trim()}`;
  }

  try {
    let urlStr = targetBase;
    if (urlStr.includes('{orderId}')) {
      urlStr = urlStr.replace(/\{orderId\}/g, encodeURIComponent(filterOrderId || ''));
    }
    if (urlStr.includes('{domain}')) {
      urlStr = urlStr.replace(/\{domain\}/g, encodeURIComponent(filterDomain || ''));
    } else {
      const u = new URL(urlStr);
      if (filterOrderId) u.searchParams.set('order_id', filterOrderId);
      if (filterDomain) u.searchParams.set('domain', filterDomain);
      urlStr = u.toString();
    }

    const resp = await fetch(urlStr, { method: 'GET', headers });
    const text = await resp.text();
    if (!resp.ok) {
      return {
        platformId: cfg.id,
        platformName: cfg.name,
        ok: false,
        sourceType: 'rest',
        summary: `${cfg.name} REST HTTP ${resp.status}`,
        portalUrl,
        orders: [],
      };
    }

    const json = parseJsonSafe(text) as Record<string, unknown> | null;
    const orders = extractGenericOrders(json, filterDomain, filterOrderId);
    const balance = json?.balance ?? json?.wallet ?? json?.credits;

    return {
      platformId: cfg.id,
      platformName: cfg.name,
      ok: true,
      sourceType: 'rest',
      summary: `${cfg.name} API Connected · ${orders.length} order(s)/deal(s)`,
      balanceText: balance != null ? String(balance).slice(0, 40) : undefined,
      portalUrl,
      orders,
    };
  } catch (err) {
    return {
      platformId: cfg.id,
      platformName: cfg.name,
      ok: false,
      sourceType: 'rest',
      summary: err instanceof Error ? err.message : `${cfg.name} details check failed`,
      portalUrl,
      orders: [],
    };
  }
}

async function fetchLinkioFullApiDetails(params: {
  apiKey: string;
  accessMode?: 'full_api' | 'mcp';
  filterDomain?: string;
  filterOrderId?: string;
}): Promise<PlatformLiveDetailsResult> {
  const cleanKey = params.apiKey.trim();
  const useFullApi =
    params.accessMode === 'full_api' ||
    (params.accessMode !== 'mcp' && cleanKey.startsWith('acc_'));

  const mcpRes = await fetchMcpDetails({
    platformId: 'linkio',
    platformName: useFullApi ? 'Linkio Full Access API + MCP' : 'Linkio MCP',
    endpointUrl: 'https://mcp.linkio.com/mcp',
    apiKey: cleanKey,
    authScheme: 'bearer',
    portalUrl: 'https://app.linkio.com',
    filterDomain: params.filterDomain,
    filterOrderId: params.filterOrderId,
  });

  if (!useFullApi) return mcpRes;

  const restHeaders = {
    Authorization: `Bearer ${cleanKey}`,
    'X-API-Key': cleanKey,
    Accept: 'application/json',
  };

  let restOk = false;
  let accountInfo = mcpRes.accountInfo || '';
  let balanceText = mcpRes.balanceText || '';
  const extraOrders: PlatformOrderDetailItem[] = [];

  try {
    const [receiptRes, ordersRes, workflowsRes] = await Promise.all([
      fetch('https://www.linkio.com/api/account/usage/receipt', { headers: restHeaders }).catch(() => null),
      fetch('https://www.linkio.com/api/orders', { headers: restHeaders }).catch(() => null),
      fetch('https://www.linkio.com/api/workflows', { headers: restHeaders }).catch(() => null),
    ]);

    if (receiptRes && receiptRes.ok) {
      restOk = true;
      const rJson = parseJsonSafe(await receiptRes.text()) as Record<string, unknown> | null;
      if (rJson && typeof rJson === 'object') {
        const plan = typeof rJson.plan === 'string' ? rJson.plan : typeof rJson.tier === 'string' ? rJson.tier : '';
        const credits = rJson.credits ?? rJson.balance ?? rJson.remaining;
        if (plan) accountInfo = `Plan: ${plan}`;
        if (credits != null) balanceText = String(credits);
      }
    }
    if (ordersRes && ordersRes.ok) {
      restOk = true;
      const oJson = parseJsonSafe(await ordersRes.text());
      extraOrders.push(...extractGenericOrders(oJson, params.filterDomain, params.filterOrderId));
    }
    if (workflowsRes && workflowsRes.ok) {
      restOk = true;
      const wJson = parseJsonSafe(await workflowsRes.text());
      extraOrders.push(...extractGenericOrders(wJson, params.filterDomain, params.filterOrderId));
    }
  } catch {
    // Non-fatal REST inspection fallback
  }

  const dedup = new Map<string, PlatformOrderDetailItem>();
  for (const o of [...mcpRes.orders, ...extraOrders]) {
    const key = `${o.id}_${o.domain}`;
    if (!dedup.has(key)) dedup.set(key, o);
  }
  const mergedOrders = Array.from(dedup.values()).slice(0, 50);

  return {
    ...mcpRes,
    platformName: 'Linkio (Full Access API + MCP)',
    ok: mcpRes.ok || restOk,
    sourceType: restOk ? 'api' : 'mcp',
    summary: restOk
      ? `Full Access API + MCP Connected · ${mergedOrders.length} order(s)/workflow(s)`
      : mcpRes.summary,
    accountInfo: accountInfo || undefined,
    balanceText: balanceText || undefined,
    orders: mergedOrders,
  };
}

export async function checkPlatformAndOrderDetails(params: {
  platformId?: string;
  filterDomain?: string;
  filterOrderId?: string;
  platforms?: UserPlatformSummary[];
  secrets: {
    collaboratorApiKey?: string;
    linkioApiKey?: string;
    linkioAccessMode?: 'full_api' | 'mcp';
    growwerApiKey?: string;
    linkwatcherApiKey?: string;
    customLookupApis?: CustomLookupApiConfig[];
  };
}): Promise<PlatformLiveDetailsResult[]> {
  const { platformId, filterDomain, filterOrderId, platforms = [], secrets } = params;
  const tasks: Array<Promise<PlatformLiveDetailsResult>> = [];
  const checkedKeys = new Set<string>();

  const shouldCheck = (candidateIds: string[]) => {
    if (!platformId || platformId === 'all') return true;
    return candidateIds.some((id) => id && id.toLowerCase() === platformId.toLowerCase());
  };

  if (secrets.collaboratorApiKey?.trim() && shouldCheck(['collaborator', 'plat_collaborator'])) {
    checkedKeys.add('collaborator');
    tasks.push(fetchCollaboratorDetails(secrets.collaboratorApiKey, filterDomain, filterOrderId));
  }
  if (secrets.growwerApiKey?.trim() && shouldCheck(['growwer', 'plat_growwer'])) {
    checkedKeys.add('growwer');
    tasks.push(fetchGrowwerDetails(secrets.growwerApiKey, filterDomain, filterOrderId));
  }
  if (secrets.linkioApiKey?.trim() && shouldCheck(['linkio', 'plat_linkio'])) {
    checkedKeys.add('linkio');
    tasks.push(
      fetchLinkioFullApiDetails({
        apiKey: secrets.linkioApiKey,
        accessMode: secrets.linkioAccessMode,
        filterDomain,
        filterOrderId,
      })
    );
  }
  if (secrets.linkwatcherApiKey?.trim() && shouldCheck(['linkwatcher', 'plat_linkwatcher'])) {
    checkedKeys.add('linkwatcher');
    tasks.push(
      fetchMcpDetails({
        platformId: 'linkwatcher',
        platformName: 'Linkwatcher',
        endpointUrl: 'https://app.linkwatcher.io/mcp',
        apiKey: secrets.linkwatcherApiKey,
        authScheme: 'bearer',
        portalUrl: 'https://app.linkwatcher.io',
        filterDomain,
        filterOrderId,
      })
    );
  }

  for (const cfg of secrets.customLookupApis || []) {
    if (!cfg.enabled || !cfg.endpointUrl?.trim()) continue;
    if (!shouldCheck([cfg.id, cfg.platformId || '', cfg.name])) continue;
    checkedKeys.add(cfg.id);
    if (cfg.platformId) checkedKeys.add(cfg.platformId);
    if (cfg.protocol === 'rest_get' || cfg.protocol === 'full_api') {
      tasks.push(fetchCustomRestDetails({ cfg, filterDomain, filterOrderId }));
    } else {
      tasks.push(
        fetchMcpDetails({
          platformId: cfg.id,
          platformName: cfg.name,
          endpointUrl: cfg.endpointUrl,
          apiKey: cfg.apiKey,
          authScheme: cfg.authScheme || 'bearer',
          portalUrl: cfg.websiteUrl || derivePortalOrigin(cfg.endpointUrl),
          filterDomain,
          filterOrderId,
        })
      );
    }
  }

  // Also include user-added platforms from Platforms & Rules that didn't map to an already-checked API
  for (const p of platforms) {
    if (!shouldCheck([p.id, p.slug, p.name])) continue;
    const builtin = resolveBuiltinSlug(p.id, p);
    if (builtin && checkedKeys.has(builtin)) continue;
    const customMatch = (secrets.customLookupApis || []).find(
      (c) =>
        c.id === p.id ||
        c.platformId === p.id ||
        c.name.toLowerCase() === p.name.toLowerCase()
    );
    if (customMatch && (checkedKeys.has(customMatch.id) || checkedKeys.has(p.id))) continue;

    // Only include non-API portal platforms if explicitly selected OR when user has fewer than 15 platforms
    if (!platformId || platformId === 'all' || platformId === p.id || platformId === p.slug) {
      const portalUrl = p.mySitesUrl || p.addSiteUrl || '';
      tasks.push(
        Promise.resolve({
          platformId: p.id,
          platformName: p.name,
          ok: true,
          sourceType: 'portal',
          summary: `${p.name} (${p.mode || 'extension'}) · ${
            p.knownExistingDomainsCount || 0
          } known listing(s) · Open dashboard for live orders or connect a Custom API/MCP key`,
          portalUrl: derivePortalOrigin(portalUrl) || portalUrl || undefined,
          orders: [],
        })
      );
    }
  }

  return Promise.all(tasks);
}

