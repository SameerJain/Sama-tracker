// the read-only Smash helper: claude answers with saved Buffalo records, queued start.gg lookups and web searches it cites
import { readFileSync } from 'node:fs';
import { buffaloPlayerLine, buffaloTotals, matchBuffaloPlayers } from '../buffalo/stats.js';
import { availableCommands } from '../commands/definitions.js';
import { HELPER_MODEL } from '../fun/generated.js';
import { language, t } from '../i18n/index.js';
import { inAskQueue } from './ask-queue.js';
import { OverBudget, claudeClient } from './claude.js';
import { fitResult } from './fit-result.js';
import { commandsOn } from '../message-settings.js';
import { CHECK_ANSWER, NOT_BUFFALO, SYSTEM, TRY_AGAIN } from './helper-prompt.js';
import { TOOLS, lookUp as realLookUp } from './lookups.js';

const defaultClient = claudeClient(90_000);
const resources = JSON.parse(readFileSync(new URL('../buffalo/smash-resources.json', import.meta.url), 'utf8'));
const FAILED = 'I couldn\'t finish that answer. Please try again, or use `/help` for bot commands.';
const NO_CREDITS = 'Error code 67.';
const OVER_BUDGET = 'The bot has used up its AI budget for today. Try again tomorrow.';
const NO_ANSWER = { error: 'Source did not answer. Do not guess the missing result.' };
const MAX_TURNS = 6;
const LOOKUPS_PER_TURN = 4;
const MAX_SEARCHES = TOOLS.find(({ name }) => name === 'web_search').max_uses;

// the last couple of questions from each person in each channel, so a follow-up makes sense
const conversations = new Map();
const REMEMBER_MS = 10 * 60_000;

function recentTurns(contextKey) {
  const saved = conversations.get(contextKey);
  return saved && Date.now() - saved.at < REMEMBER_MS ? saved.turns : [];
}

function remember(contextKey, turns) {
  conversations.delete(contextKey);
  conversations.set(contextKey, { at: Date.now(), turns: turns.slice(-2) });
  while (conversations.size > 100) conversations.delete(conversations.keys().next().value);
}

// what can be said without claude: the saved record of anyone they named
function localAnswer(question) {
  return [t(FAILED), matchBuffaloPlayers(question).map(buffaloPlayerLine).join('\n')].filter(Boolean).join('\n\n');
}

export async function askSmash(text, {
  client = defaultClient, lookUp = realLookUp, scope = null, contextKey = null, onStatus, timeoutMs = 75_000,
} = {}) {
  const question = String(text ?? '').trim().slice(0, 2000);
  if (!question) return t('Ask something, like "how often did Tea attend" or "how do I beat Snake".');
  if (/how (?:were|are) (?:you|u) made|who (?:made|created|built) you/i.test(question)) {
    return t('I\'m an AI, and beyond that I don\'t answer that. `/help` lists what I can do, or try `/ask-me` with a Smash question.');
  }
  if (!client) return localAnswer(question);
  return inAskQueue(async () => {
    const history = recentTurns(contextKey);
    const controller = new AbortController();
    const { signal } = controller;
    let timer;
    const outOfTime = new Promise((resolve) => {
      timer = setTimeout(() => { controller.abort(); resolve(localAnswer(question)); }, timeoutMs);
    });
    try {
      const answer = await Promise.race([answerOrFallback(question, { client, lookUp, history, signal }), outOfTime]);
      const answered = !signal.aborted && !answer.startsWith(t(FAILED)) && ![t(NO_CREDITS), t(OVER_BUDGET)].includes(answer);
      if (contextKey && answered) remember(contextKey, [...history, { question, answer }]);
      return answer;
    } finally {
      clearTimeout(timer);
    }
  }, { scope, onStatus });
}

async function answerOrFallback(question, options) {
  try {
    return await answerQuestion(question, options) ?? localAnswer(question);
  } catch (err) {
    if (err instanceof OverBudget) return t(OVER_BUDGET);
    console.error('ask-me failed:', err.status ?? err.name);
    // out of credits comes as a 400 saying so, though anthropic documents 402 for billing. nothing works until someone tops up
    const outOfCredits = err.status === 402 || /credit balance is too low/i.test(err.message);
    return outOfCredits ? t(NO_CREDITS) : localAnswer(question);
  }
}

const textOf = (content) => content.filter((block) => block.type === 'text').map((block) => block.text).join('').trim();

// max_uses covers a whole turn, tool follow-ups included, and the TRY_AGAIN retry is a new turn with a fresh
// allowance. carrying what's left of the first try's searches into it keeps one question to MAX_SEARCHES in all
function toolsFor(local, searches, triedAgain) {
  const base = local ? TOOLS : TOOLS.filter(({ name }) => name !== 'buffalo_stats');
  if (!triedAgain) return base;
  const left = MAX_SEARCHES - searches;
  if (left <= 0) return base.filter(({ name }) => name !== 'web_search');
  return base.map((tool) => tool.name === 'web_search' ? { ...tool, max_uses: Math.min(left, MAX_SEARCHES) } : tool);
}

// null when claude runs out of turns, or its second try still isn't about the question
async function answerQuestion(question, { client, lookUp, history, signal }) {
  // a server without the Buffalo commands isn't in Buffalo
  const local = commandsOn('data');
  const messages = [{ role: 'user', content: JSON.stringify({
    question, previousHelperExchanges: history,
    ...(local && { localPlayers: matchBuffaloPlayers(question).map(buffaloPlayerLine), coverage: buffaloTotals() }),
    commands: availableCommands().map(({ name, description, options }) => ({ name, description, options })),
    resources,
  }) }];
  const system = `${SYSTEM}${local ? '' : `\n${NOT_BUFFALO}`}\nCurrent UTC time: ${new Date().toISOString()}. Server language: ${language()}.`;
  let triedAgain = false;
  let searches = 0;
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    signal.throwIfAborted();
    const request = { model: HELPER_MODEL, max_tokens: 16000, system, tools: toolsFor(local, searches, triedAgain), messages };
    const { content, stop_reason: stopReason, usage } = await client.messages.create(request, { signal });
    searches += usage?.server_tool_use?.web_search_requests ?? 0;
    const calls = content.filter((block) => block.type === 'tool_use');
    if (calls.length) {
      messages.push({ role: 'assistant', content }, { role: 'user', content: await toolResults(calls, question, lookUp) });
      continue;
    }
    if (stopReason === 'pause_turn') {
      messages.push({ role: 'assistant', content });
      continue;
    }
    const answer = textOf(content).split(/\n\s*(?:\*\*)?(?:what['’]s )?missing(?:\*\*)?:/i, 1)[0].trim();
    if (!answer) return null;
    if (await addressesQuestion(client, question, answer, signal)) return answer;
    if (triedAgain) return null;
    triedAgain = true;
    messages.push({ role: 'assistant', content }, { role: 'user', content: TRY_AGAIN });
  }
  return null;
}

async function toolResults(calls, question, lookUp) {
  const results = [];
  for (const [i, call] of calls.entries()) {
    const reply = { type: 'tool_result', tool_use_id: call.id };
    // every call has to get a reply, looked up or not
    if (i >= LOOKUPS_PER_TURN) results.push({ ...reply, content: '{"error":"Lookup budget reached"}', is_error: true });
    else results.push({ ...reply, content: fitResult(await lookUp(call, question).catch(() => NO_ANSWER)) });
  }
  return results;
}

async function addressesQuestion(client, question, answer, signal) {
  try {
    const check = await client.messages.create({
      // thinking would use up the 30 tokens before the YES or NO
      model: HELPER_MODEL, max_tokens: 30, thinking: { type: 'disabled' }, system: CHECK_ANSWER,
      messages: [{ role: 'user', content: JSON.stringify({ question, answer }) }],
    }, { signal });
    return !/^no\b/i.test(textOf(check.content));
  } catch {
    // a verification outage must not discard an answer that was already produced.
    return true;
  }
}
