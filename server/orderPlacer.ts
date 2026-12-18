import crypto from 'crypto';
import type {
  CustomLookupApiConfig,
  OrderBrief,
  OrderCartItem,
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

export async function placeMultiPlatformOrders(params: {
  brief: OrderBrief & { orderTypeSummary?: string };
  items: OrderCartItem[];
  secrets: {
    collaboratorApiKey?: string;
    linkioApiKey?: string;
    growwerApiKey?: string;
    linkwatcherApiKey?: string;
    customLookupApis?: CustomLookupApiConfig[];
  };
}): Promise<PlatformOrderItemResult[]> {
  const { brief, items, secrets } = params;
  if (!Array.isArray(items) || items.length === 0) return [];

  const grouped = new Map<string, OrderCartItem[]>();
  for (const it of items.slice(0, 50)) {
    const list = grouped.get(it.platformId) || [];
    list.push(it);
    grouped.set(it.platformId, list);
  }

  const tasks: Array<Promise<PlatformOrderItemResult[]>> = [];

  for (const [platformId, groupItems] of grouped.entries()) {
    if (platformId === 'collaborator') {
      tasks.push(
        placeCollaboratorOrders(secrets.collaboratorApiKey || '', groupItems, brief)
      );
    } else if (platformId === 'growwer') {
      tasks.push(placeGrowwerOrders(secrets.growwerApiKey || '', groupItems, brief));
    } else if (platformId === 'linkio') {
      tasks.push(
        placeMcpOrders({
          endpointUrl: 'https://mcp.linkio.com/mcp',
          apiKey: secrets.linkioApiKey || '',
          authScheme: 'bearer',
          items: groupItems,
          brief,
        })
      );
    } else if (platformId === 'linkwatcher') {
      tasks.push(
        placeMcpOrders({
          endpointUrl: 'https://app.linkwatcher.io/mcp',
          apiKey: secrets.linkwatcherApiKey || '',
          authScheme: 'bearer',
          items: groupItems,
          brief,
        })
      );
    } else {
      const custom = (secrets.customLookupApis || []).find((c) => c.id === platformId);
      if (custom && custom.protocol === 'mcp') {
        tasks.push(
          placeMcpOrders({
            endpointUrl: custom.endpointUrl,
            apiKey: custom.apiKey,
            authScheme: custom.authScheme || 'bearer',
            items: groupItems,
            brief,
          })
        );
      } else {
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
              message: `${it.platformName} supports direct website checkout only — click Open Checkout with your brief copied.`,
              checkoutUrl: it.listingUrl || custom?.endpointUrl,
            }))
          )
        );
      }
    }
  }

  const settled = await Promise.all(tasks);
  const byId = new Map<string, PlatformOrderItemResult>();
  for (const list of settled) {
    for (const r of list) byId.set(r.cartItemId, r);
  }

  // Return results in original cart order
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
