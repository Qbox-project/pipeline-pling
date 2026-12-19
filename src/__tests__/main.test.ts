import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  context: {
    eventName: 'push',
    payload: {} as unknown,
  },
  getBooleanInput: vi.fn<(name: string) => boolean>(),
  getInput: vi.fn<(name: string, options?: { required?: boolean }) => string>(),
  info: vi.fn<(message: string) => void>(),
  warning: vi.fn<(message: string) => void>(),
  setFailed: vi.fn<(message: string) => void>(),
  buildDiscordMessage: vi.fn(),
  buildPullRequestMessage: vi.fn(),
  buildIssueMessage: vi.fn(),
  sendDiscordWebhook: vi.fn(),
}));

vi.mock('@actions/core', () => ({
  getBooleanInput: mocks.getBooleanInput,
  getInput: mocks.getInput,
  info: mocks.info,
  warning: mocks.warning,
  setFailed: mocks.setFailed,
}));

vi.mock('@actions/github', () => ({
  context: mocks.context,
}));

vi.mock('../message.js', async () => {
  const actual = await vi.importActual<typeof import('../message.js')>(
    '../message.js',
  );

  return {
    ...actual,
    buildDiscordMessage: mocks.buildDiscordMessage,
  };
});

vi.mock('../discord.js', () => ({
  sendDiscordWebhook: mocks.sendDiscordWebhook,
}));

vi.mock('../pull-request.js', async () => {
  const actual = await vi.importActual<typeof import('../pull-request.js')>(
    '../pull-request.js',
  );

  return {
    ...actual,
    buildPullRequestMessage: mocks.buildPullRequestMessage,
  };
});

vi.mock('../issue.js', async () => {
  const actual = await vi.importActual<typeof import('../issue.js')>(
    '../issue.js',
  );

  return {
    ...actual,
    buildIssueMessage: mocks.buildIssueMessage,
  };
});

import { run } from '../main.js';
import type {
  DiscordComponentsMessage,
  IssuesPayload,
  PullRequestPayload,
  PushCommit,
  PushPayload,
} from '../types.js';

const WEBHOOK_URL = 'https://discord.com/api/webhooks/123/token';

const discordMessage: DiscordComponentsMessage = {
  flags: 1 << 15,
  allowed_mentions: { parse: [] },
  components: [
    {
      type: 17,
      components: [{ type: 10, content: 'test message' }],
    },
  ],
};

function makeCommit(overrides: Partial<PushCommit> = {}): PushCommit {
  return {
    id: '04ea116975c20db99cd710337d0bc7ce90e13a65',
    message: 'feat: visible change',
    url: 'https://github.com/Qbox-project/pipeline-pling/commit/04ea116975c20db99cd710337d0bc7ce90e13a65',
    timestamp: '2026-07-20T00:00:00Z',
    author: {
      name: 'Contributor',
      email: '12345+contributor@users.noreply.github.com',
      username: 'contributor',
    },
    committer: {
      name: 'Contributor',
      email: '12345+contributor@users.noreply.github.com',
      username: 'contributor',
    },
    ...overrides,
  };
}

function makePayload(overrides: Partial<PushPayload> = {}): PushPayload {
  return {
    ref: 'refs/heads/main',
    compare: 'https://github.com/Qbox-project/pipeline-pling/compare/before...after',
    commits: [makeCommit()],
    repository: {
      name: 'pipeline-pling',
      full_name: 'Qbox-project/pipeline-pling',
      html_url: 'https://github.com/Qbox-project/pipeline-pling',
    },
    sender: {
      login: 'contributor',
      type: 'User',
      avatar_url: 'https://avatars.githubusercontent.com/u/12345?v=4',
    },
    pusher: {
      name: 'contributor',
    },
    ...overrides,
  };
}

function makePullRequestPayload(
  overrides: Partial<PullRequestPayload> = {},
): PullRequestPayload {
  return {
    action: 'opened',
    number: 42,
    pull_request: {
      number: 42,
      html_url: 'https://github.com/Qbox-project/pipeline-pling/pull/42',
      title: 'feat: add pull request notifications',
      body: 'A useful summary.',
      draft: false,
      merged: false,
      user: {
        login: 'contributor',
        type: 'User',
        avatar_url: 'https://avatars.githubusercontent.com/u/12345?v=4',
      },
      author_association: 'CONTRIBUTOR',
      head: { ref: 'feature/notifications', label: 'contributor:feature/notifications' },
      base: { ref: 'main', label: 'Qbox-project:main' },
      labels: [],
      assignees: [],
      requested_reviewers: [],
      additions: 120,
      deletions: 10,
      changed_files: 4,
    },
    repository: {
      name: 'pipeline-pling',
      full_name: 'Qbox-project/pipeline-pling',
      html_url: 'https://github.com/Qbox-project/pipeline-pling',
    },
    sender: {
      login: 'contributor',
      type: 'User',
      avatar_url: 'https://avatars.githubusercontent.com/u/12345?v=4',
    },
    ...overrides,
  };
}

function makeIssuePayload(
  overrides: Partial<IssuesPayload> = {},
): IssuesPayload {
  return {
    action: 'opened',
    issue: {
      number: 51,
      html_url: 'https://github.com/Qbox-project/pipeline-pling/issues/51',
      title: 'Support issue notifications',
      body: 'A useful issue summary.',
      state: 'open',
      user: {
        login: 'reporter',
        type: 'User',
        avatar_url: 'https://avatars.githubusercontent.com/u/54321?v=4',
      },
      author_association: 'NONE',
      labels: [],
      assignees: [],
      comments: 0,
    },
    repository: {
      name: 'pipeline-pling',
      full_name: 'Qbox-project/pipeline-pling',
      html_url: 'https://github.com/Qbox-project/pipeline-pling',
    },
    sender: {
      login: 'reporter',
      type: 'User',
      avatar_url: 'https://avatars.githubusercontent.com/u/54321?v=4',
    },
    ...overrides,
  };
}

function setInputs(
  stringInputs: Record<string, string> = {},
  booleanInputs: Record<string, boolean> = {},
): void {
  const strings: Record<string, string> = {
    'webhook-url': WEBHOOK_URL,
    ...stringInputs,
  };
  const booleans: Record<string, boolean> = {
    'skip-bots': true,
    'use-sender-avatar': true,
    'use-repo-username': true,
    'hide-links': false,
    'compact-mode': false,
    'highlight-first-time-contributors': true,
    ...booleanInputs,
  };

  mocks.getInput.mockImplementation((name) => strings[name] ?? '');
  mocks.getBooleanInput.mockImplementation((name) => booleans[name] ?? false);
}

describe('run', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.context.eventName = 'push';
    mocks.context.payload = makePayload();
    mocks.buildDiscordMessage.mockReturnValue(discordMessage);
    mocks.buildPullRequestMessage.mockReturnValue(discordMessage);
    mocks.buildIssueMessage.mockReturnValue(discordMessage);
    mocks.sendDiscordWebhook.mockResolvedValue(undefined);
    setInputs();
  });

  it('skips unsupported GitHub events before reading inputs', async () => {
    mocks.context.eventName = 'workflow_dispatch';

    await run();

    expect(mocks.info).toHaveBeenCalledWith(
      'Event workflow_dispatch is not supported; skipping.',
    );
    expect(mocks.getInput).not.toHaveBeenCalled();
    expect(mocks.buildDiscordMessage).not.toHaveBeenCalled();
    expect(mocks.sendDiscordWebhook).not.toHaveBeenCalled();
  });

  it.each([
    ['pull_request', 'Pull request'],
    ['pull_request_target', 'Pull request'],
    ['issues', 'Issue'],
    ['push', 'Push'],
  ])('skips malformed %s payloads safely', async (eventName, label) => {
    mocks.context.eventName = eventName;
    mocks.context.payload = { action: 'opened' };

    await run();

    expect(mocks.warning).toHaveBeenCalledWith(
      `${label} event payload is missing required fields; skipping.`,
    );
    expect(mocks.buildPullRequestMessage).not.toHaveBeenCalled();
    expect(mocks.buildIssueMessage).not.toHaveBeenCalled();
    expect(mocks.buildDiscordMessage).not.toHaveBeenCalled();
    expect(mocks.sendDiscordWebhook).not.toHaveBeenCalled();
  });

  it.each(['pull_request', 'pull_request_target'])(
    'renders and sends supported %s lifecycle events',
    async (eventName) => {
      const payload = makePullRequestPayload();
      mocks.context.eventName = eventName;
      mocks.context.payload = payload;
      setInputs({
        'pull-request-actions': 'opened,closed',
        'thread-id': 'pr-thread',
        'accent-color': '#123456',
      });

      await run();

      expect(mocks.buildPullRequestMessage).toHaveBeenCalledWith(payload, {
        accentColor: 0x123456,
        useSenderAvatar: true,
        useRepoUsername: true,
        repoName: undefined,
        hideLinks: false,
        compactMode: false,
        nameAnonUsers: [],
        fullAnonUsers: [],
        bodyMaxLength: 320,
        details: ['body', 'labels', 'reviewers', 'assignees', 'stats'],
        highlightFirstTimeContributors: true,
        sizeThresholds: [100, 500, 1000],
        eventColors: {},
        labelColorPriority: [],
        redactLabels: [],
      });
      expect(mocks.sendDiscordWebhook).toHaveBeenCalledWith({
        webhookUrl: WEBHOOK_URL,
        message: discordMessage,
        threadId: 'pr-thread',
      });
    },
  );

  it('routes pull request notifications to event-specific webhook and thread overrides', async () => {
    const pullRequestWebhook = 'https://discord.com/api/webhooks/456/pr-token';
    mocks.context.eventName = 'pull_request_target';
    mocks.context.payload = makePullRequestPayload();
    setInputs({
      'thread-id': 'fallback-thread',
      'pull-request-webhook-url': pullRequestWebhook,
      'pull-request-thread-id': 'pr-thread',
    });

    await run();

    expect(mocks.sendDiscordWebhook).toHaveBeenCalledWith({
      webhookUrl: pullRequestWebhook,
      message: discordMessage,
      threadId: 'pr-thread',
    });
  });

  it.each([
    ['pull_request_target', 'pull-request'],
    ['issues', 'issue'],
  ])('supports explicit thread resets for %s', async (event, key) => {
    mocks.context.eventName = event;
    mocks.context.payload = event === 'issues' ? makeIssuePayload() : makePullRequestPayload();
    setInputs({
      'thread-id': '123',
      [key + '-webhook-url']: 'https://discord.invalid/other',
      [key + '-thread-id']: 'none',
    });
    await run();
    expect(mocks.sendDiscordWebhook).toHaveBeenCalledWith({
      webhookUrl: 'https://discord.invalid/other',
      threadId: 'none',
      message: discordMessage,
    });
  });

  it('skips pull request activities outside the configured lifecycle actions', async () => {
    mocks.context.eventName = 'pull_request_target';
    mocks.context.payload = makePullRequestPayload({ action: 'synchronize' });
    setInputs({ 'pull-request-actions': 'opened,closed' });

    await run();

    expect(mocks.info).toHaveBeenCalledWith(
      'Pull request action "synchronize" is not enabled; skipping.',
    );
    expect(mocks.buildPullRequestMessage).not.toHaveBeenCalled();
    expect(mocks.sendDiscordWebhook).not.toHaveBeenCalled();
  });

  it('warns about unknown pull request action settings', async () => {
    mocks.context.eventName = 'pull_request';
    mocks.context.payload = makePullRequestPayload();
    setInputs({ 'pull-request-actions': 'opened,teleported' });

    await run();

    expect(mocks.warning).toHaveBeenCalledWith(
      'Unknown pull-request-actions value "teleported"; ignoring.',
    );
    expect(mocks.sendDiscordWebhook).toHaveBeenCalledOnce();
  });

  it('applies pull request draft and smart branch filters', async () => {
    mocks.context.eventName = 'pull_request_target';
    mocks.context.payload = makePullRequestPayload({
      pull_request: {
        ...makePullRequestPayload().pull_request,
        draft: true,
      },
    });
    setInputs({
      'pull-request-drafts': 'exclude',
      'pull-request-base-allowlist': 'main',
      'pull-request-head-allowlist': 'contributor:feature/**',
    });

    await run();

    expect(mocks.info).toHaveBeenCalledWith(
      'Draft pull request notifications are disabled; skipping.',
    );
    expect(mocks.sendDiscordWebhook).not.toHaveBeenCalled();
  });

  it('warns and includes drafts for invalid draft settings', async () => {
    mocks.context.eventName = 'pull_request';
    mocks.context.payload = makePullRequestPayload();
    setInputs({ 'pull-request-drafts': 'sometimes' });

    await run();

    expect(mocks.warning).toHaveBeenCalledWith(
      'Invalid pull-request-drafts value "sometimes"; expected include or exclude. Defaulting to include.',
    );
    expect(mocks.sendDiscordWebhook).toHaveBeenCalledOnce();
  });

  it('renders and sends issue lifecycle events', async () => {
    const payload = makeIssuePayload();
    mocks.context.eventName = 'issues';
    mocks.context.payload = payload;
    setInputs({
      'issue-actions': 'opened,closed',
      'thread-id': 'issue-thread',
    });

    await run();

    expect(mocks.buildIssueMessage).toHaveBeenCalledWith(payload, {
      accentColor: undefined,
      useSenderAvatar: true,
      useRepoUsername: true,
      repoName: undefined,
      hideLinks: false,
      compactMode: false,
      nameAnonUsers: [],
      fullAnonUsers: [],
      bodyMaxLength: 320,
      details: ['body', 'type', 'labels', 'assignees', 'milestone'],
      highlightFirstTimeContributors: true,
      eventColors: {},
      labelColorPriority: [],
      redactLabels: [],
    });
    expect(mocks.sendDiscordWebhook).toHaveBeenCalledWith({
      webhookUrl: WEBHOOK_URL,
      message: discordMessage,
      threadId: 'issue-thread',
    });
  });

  it('routes issue notifications to event-specific webhook and thread overrides', async () => {
    const issueWebhook = 'https://discord.com/api/webhooks/789/issue-token';
    mocks.context.eventName = 'issues';
    mocks.context.payload = makeIssuePayload();
    setInputs({
      'thread-id': 'fallback-thread',
      'issue-webhook-url': issueWebhook,
      'issue-thread-id': 'issue-thread',
    });

    await run();

    expect(mocks.sendDiscordWebhook).toHaveBeenCalledWith({
      webhookUrl: issueWebhook,
      message: discordMessage,
      threadId: 'issue-thread',
    });
  });

  it('skips issue activities outside the configured lifecycle actions', async () => {
    mocks.context.eventName = 'issues';
    mocks.context.payload = makeIssuePayload({ action: 'labeled' });
    setInputs({ 'issue-actions': 'opened,closed' });

    await run();

    expect(mocks.info).toHaveBeenCalledWith(
      'Issue action "labeled" is not enabled; skipping.',
    );
    expect(mocks.buildIssueMessage).not.toHaveBeenCalled();
    expect(mocks.sendDiscordWebhook).not.toHaveBeenCalled();
  });

  it('warns about unknown issue action settings', async () => {
    mocks.context.eventName = 'issues';
    mocks.context.payload = makeIssuePayload();
    setInputs({ 'issue-actions': 'opened,teleported' });

    await run();

    expect(mocks.warning).toHaveBeenCalledWith(
      'Unknown issue-actions value "teleported"; ignoring.',
    );
    expect(mocks.sendDiscordWebhook).toHaveBeenCalledOnce();
  });

  it('applies issue label filtering', async () => {
    mocks.context.eventName = 'issues';
    mocks.context.payload = makeIssuePayload({
      issue: {
        ...makeIssuePayload().issue,
        labels: [{ name: 'internal', color: 'cccccc' }],
      },
    });
    setInputs({ 'issue-label-denylist': 'Internal' });

    await run();

    expect(mocks.info).toHaveBeenCalledWith(
      'Issue has denylisted label "internal"; skipping.',
    );
    expect(mocks.sendDiscordWebhook).not.toHaveBeenCalled();
  });

  it('parses activity display controls and warns about invalid values', async () => {
    const payload = makePullRequestPayload();
    mocks.context.eventName = 'pull_request';
    mocks.context.payload = payload;
    setInputs(
      {
        'pull-request-details': 'body,labels,mystery',
        'body-max-length': '2000',
        'pull-request-size-thresholds': 'large,larger,largest',
      },
      { 'highlight-first-time-contributors': false },
    );

    await run();

    expect(mocks.warning).toHaveBeenCalledWith(
      'Unknown pull-request-details value "mystery"; ignoring.',
    );
    expect(mocks.warning).toHaveBeenCalledWith(
      'body-max-length value "2000" is outside 0 to 1000; clamping to 1000.',
    );
    expect(mocks.warning).toHaveBeenCalledWith(
      'Invalid pull-request-size-thresholds value "large,larger,largest"; expected three ascending non-negative integers. Defaulting to 100,500,1000.',
    );
    expect(mocks.buildPullRequestMessage).toHaveBeenCalledWith(
      payload,
      expect.objectContaining({
        bodyMaxLength: 1000,
        details: ['body', 'labels'],
        highlightFirstTimeContributors: false,
        sizeThresholds: [100, 500, 1000],
      }),
    );
  });

  it.each([',500,1000', '1e2,500,1000', '1.0,2,3', '0x10,20,30', '1,2,9007199254740992'])(
    'rejects invalid PR thresholds %s',
    async (value) => {
      mocks.context.eventName = 'pull_request';
      mocks.context.payload = makePullRequestPayload();
      setInputs({ 'pull-request-size-thresholds': value });
      await run();
      expect(mocks.warning).toHaveBeenCalledWith(expect.stringContaining('Invalid pull-request-size'));
      expect(mocks.buildPullRequestMessage.mock.calls[0][1].sizeThresholds).toEqual([100, 500, 1000]);
    },
  );

  it('accepts a zero first threshold and whitespace around decimal values', async () => {
    mocks.context.eventName = 'pull_request';
    mocks.context.payload = makePullRequestPayload();
    setInputs({ 'pull-request-size-thresholds': '0, 10, 20' });
    await run();
    expect(mocks.buildPullRequestMessage.mock.calls[0][1].sizeThresholds).toEqual([0, 10, 20]);
    expect(mocks.warning).not.toHaveBeenCalled();
  });

  it('clamps negative activity body limits to zero', async () => {
    const payload = makeIssuePayload();
    mocks.context.eventName = 'issues';
    mocks.context.payload = payload;
    setInputs({ 'body-max-length': '-10' });

    await run();

    expect(mocks.warning).toHaveBeenCalledWith(
      'body-max-length value "-10" is outside 0 to 1000; clamping to 0.',
    );
    expect(mocks.buildIssueMessage).toHaveBeenCalledWith(
      payload,
      expect.objectContaining({ bodyMaxLength: 0 }),
    );
  });

  it.each([
    ['pull_request_target', 'pull-request'],
    ['issues', 'issue'],
  ])('handles literal commas in %s label rules', async (event, key) => {
    const payload = makeIssuePayload();
    const pr = makePullRequestPayload();
    const labels = [{ name: 'Private, internal', color: 'cccccc' }];
    payload.issue.labels = labels;
    pr.pull_request.labels = labels;
    mocks.context.eventName = event;
    mocks.context.payload = event === 'issues' ? payload : pr;
    const rules = '["Private, INTERNAL", "bug"]';
    setInputs({
      [key + '-label-allowlist']: rules,
      'redact-labels': rules,
      'label-color-priority': rules,
    });
    await run();
    const build = event === 'issues' ? mocks.buildIssueMessage : mocks.buildPullRequestMessage;
    expect(build.mock.calls[0][1]).toMatchObject({
      redactLabels: ['private, internal', 'bug'],
      labelColorPriority: ['private, internal', 'bug'],
    });

    setInputs({ [key + '-label-denylist']: rules });
    await run();
    expect(mocks.sendDiscordWebhook).toHaveBeenCalledOnce();
  });

  it('also redacts the full literal value of a plain comma list', async () => {
    mocks.context.eventName = 'issues';
    mocks.context.payload = makeIssuePayload();
    setInputs({
      'redact-labels': 'Private, internal',
      'label-color-priority': '[bug], help wanted',
    });
    await run();
    expect(mocks.buildIssueMessage.mock.calls[0][1]).toMatchObject({
      redactLabels: ['private', 'internal', 'private, internal'],
      labelColorPriority: ['[bug]', 'help wanted'],
    });
  });

  it.each(['["private",', '["private", 123]', '[123]', '[null, "private"]'])(
    'prevents delivery with malformed privacy rules %s',
    async (value) => {
      mocks.context.eventName = 'issues';
      mocks.context.payload = makeIssuePayload();
      setInputs({ 'redact-labels': value });
      await expect(run()).rejects.toThrow('JSON label list');
      expect(mocks.sendDiscordWebhook).not.toHaveBeenCalled();
    },
  );

  it('passes validated event and label colors to activity rendering', async () => {
    const payload = makeIssuePayload();
    mocks.context.eventName = 'issues';
    mocks.context.payload = payload;
    setInputs({
      'event-colors': 'issue.opened=#123456,unknown=#abcdef',
      'label-color-priority': 'security, Bug',
    });

    await run();

    expect(mocks.warning).toHaveBeenCalledWith(
      'Unknown event-colors key "unknown"; skipping.',
    );
    expect(mocks.buildIssueMessage).toHaveBeenCalledWith(
      payload,
      expect.objectContaining({
        eventColors: { 'issue.opened': 0x123456 },
        labelColorPriority: ['security', 'bug'],
        redactLabels: [],
      }),
    );
  });

  it('parses action inputs and passes them through to rendering and delivery', async () => {
    const payload = makePayload();
    mocks.context.payload = payload;
    setInputs(
      {
        'thread-id': 'thread-123',
        'anon-keyword': '!private',
        'silent-keyword': '!quiet',
        'branch-allowlist': 'main, develop',
        'branch-denylist': 'release',
        'accent-color': '#123456',
        'branch-colors': 'main=#abcdef',
        'repo-name': 'Pipeline Pling',
        'name-anon-users': 'Alice, bob',
        'full-anon-users': 'Carol',
      },
      {
        'skip-bots': false,
        'use-sender-avatar': false,
        'use-repo-username': false,
        'hide-links': true,
        'compact-mode': true,
      },
    );

    await run();

    expect(mocks.buildDiscordMessage).toHaveBeenCalledWith(payload, {
      anonKeyword: '!private',
      hidePushLinks: false,
      accentColor: 0xabcdef,
      useSenderAvatar: false,
      useRepoUsername: false,
      repoName: 'Pipeline Pling',
      hideLinks: true,
      compactMode: true,
      nameAnonUsers: ['alice', 'bob'],
      fullAnonUsers: ['carol'],
    });
    expect(mocks.sendDiscordWebhook).toHaveBeenCalledWith({
      webhookUrl: WEBHOOK_URL,
      message: discordMessage,
      threadId: 'thread-123',
    });
  });

  it('removes silent commits before rendering the notification', async () => {
    const visibleCommit = makeCommit({
      id: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      message: 'fix: visible',
    });
    mocks.context.payload = makePayload({
      commits: [
        makeCommit({ message: 'chore: hidden\n\n!quiet' }),
        visibleCommit,
      ],
    });
    setInputs({ 'silent-keyword': '!quiet' });

    await run();

    const [renderedPayload] = mocks.buildDiscordMessage.mock.calls[0];
    expect(renderedPayload.commits).toEqual([visibleCommit]);
    expect(mocks.sendDiscordWebhook).toHaveBeenCalledOnce();
  });

  it('hides push links when a silent commit is also private', async () => {
    const visible = makeCommit();
    const hidden = makeCommit({
      author: { name: 'Hidden', email: 'hidden@example.com', username: 'Hidden' },
      message: 'private change\n\n!silent',
    });
    mocks.context.payload = makePayload({ commits: [visible, hidden] });
    setInputs({ 'full-anon-users': 'hidden' });
    const real = await vi.importActual<typeof import('../message.js')>('../message.js');
    mocks.buildDiscordMessage.mockImplementationOnce(real.buildDiscordMessage);
    await run();

    const sent = JSON.stringify(mocks.sendDiscordWebhook.mock.calls[0][0].message);
    expect(sent).not.toContain('/compare/');
    expect(sent).not.toContain('/tree/');
    expect(sent).not.toContain('private change');
    expect(sent).toContain(visible.url);
  });

  it('accepts null commit emails while checking the privacy list', async () => {
    const commit = makeCommit({
      author: { name: 'Contributor', email: null },
      committer: { name: 'Maintainer', email: null },
    });
    mocks.context.payload = makePayload({ commits: [commit] });
    setInputs({ 'full-anon-users': 'another' });
    const real = await vi.importActual<typeof import('../message.js')>('../message.js');
    mocks.buildDiscordMessage.mockImplementationOnce(real.buildDiscordMessage);
    await run();
    expect(mocks.sendDiscordWebhook).toHaveBeenCalledOnce();
  });

  it('accepts an issue type without a color', async () => {
    const payload = makeIssuePayload();
    mocks.context.eventName = 'issues';
    mocks.context.payload = {
      ...payload,
      issue: { ...payload.issue, type: { name: 'Task', color: null } },
    };
    await run();
    expect(mocks.sendDiscordWebhook).toHaveBeenCalledOnce();
  });

  it('never requires a webhook for filtered bot events', async () => {
    mocks.context.payload = makePayload({ sender: { login: 'automation[bot]', type: 'Bot' } });
    mocks.getInput.mockImplementation((name, options) => {
      if (name === 'webhook-url' && options?.required) throw new Error('Missing webhook');
      return '';
    });
    await run();
    expect(mocks.sendDiscordWebhook).not.toHaveBeenCalled();
    expect(mocks.info).toHaveBeenCalledWith('Push sender is a bot; skipping.');
  });

  it('does not render or send when every commit is silent', async () => {
    mocks.context.payload = makePayload({
      commits: [makeCommit({ message: 'chore: hidden\n\n!quiet' })],
    });
    setInputs({ 'silent-keyword': '!quiet' });

    await run();

    expect(mocks.info).toHaveBeenCalledWith(
      'All commits in push are silent; skipping.',
    );
    expect(mocks.buildDiscordMessage).not.toHaveBeenCalled();
    expect(mocks.sendDiscordWebhook).not.toHaveBeenCalled();
  });

  it('warns about an invalid accent color and uses the repository fallback', async () => {
    setInputs({ 'accent-color': 'not-a-color' });

    await run();

    expect(mocks.warning).toHaveBeenCalledWith(
      'Invalid accent-color "not-a-color"; falling back to repository hash color.',
    );
    const [, options] = mocks.buildDiscordMessage.mock.calls[0];
    expect(options.accentColor).toEqual(expect.any(Number));
  });

  it('warns and falls back to defaults for invalid boolean inputs', async () => {
    setInputs({
      'skip-bots': 'maybe',
      'use-sender-avatar': 'yes',
      'use-repo-username': '1',
      'hide-links': 'nope',
      'compact-mode': 'on',
      'highlight-first-time-contributors': 'nah',
    });
    mocks.getBooleanInput.mockImplementation((name) => {
      throw new Error(`Input does not meet YAML 1.2 "Core Schema" specification: ${name}`);
    });

    mocks.context.eventName = 'issues';
    mocks.context.payload = makeIssuePayload();

    await run();

    expect(mocks.warning).toHaveBeenCalledWith(
      'Invalid skip-bots value "maybe"; defaulting to true.',
    );
    expect(mocks.warning).toHaveBeenCalledWith(
      'Invalid use-sender-avatar value "yes"; defaulting to true.',
    );
    expect(mocks.warning).toHaveBeenCalledWith(
      'Invalid use-repo-username value "1"; defaulting to true.',
    );
    expect(mocks.warning).toHaveBeenCalledWith(
      'Invalid hide-links value "nope"; defaulting to false.',
    );
    expect(mocks.warning).toHaveBeenCalledWith(
      'Invalid compact-mode value "on"; defaulting to false.',
    );
    expect(mocks.warning).toHaveBeenCalledWith(
      'Invalid highlight-first-time-contributors value "nah"; defaulting to true.',
    );
    expect(mocks.buildIssueMessage).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        useSenderAvatar: true,
        useRepoUsername: true,
        hideLinks: false,
        compactMode: false,
        highlightFirstTimeContributors: true,
      }),
    );
    expect(mocks.sendDiscordWebhook).toHaveBeenCalledOnce();
  });
});
