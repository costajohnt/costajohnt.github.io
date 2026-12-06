---
title: "500 Merged PRs Without Opening an IDE"
subtitle: "My job moved a level above the code, into the factory that writes it"
date: 2026-12-06
readTime: 4
cover: "/assets/covers/500-merged-prs-no-ide.png"
tags: ["open-source", "ai", "claude-code", "coding-agents"]
seoTitle: "500 Merged Open Source PRs in 2026 Without Opening an IDE"
seoDescription: "500 merged PRs into 124 open source projects this year, without an IDE. Agents write, review, and test the code, and my work is the factory that runs them."
---

In November I was on paternity leave, holding a sleeping baby for hours at a time with one hand free. That hand ran my open source work from my phone. Most of it was watching agents work, reading their reports, and asking them to improve [OSS Autopilot](https://github.com/costajohnt/oss-autopilot), the Claude Code plugin I built to run my contributions. 183 of my pull requests merged that month.

In April I wrote about [my first 100 merged PRs](/writing/100-merged-prs-what-i-learned-contributing-to-open-source-with-ai/). On December 6 the count for the year reached 500, all merged into other people's projects with at least 100 stars. They span 124 projects in 11 languages. 93 are in Ink, React for the terminal, where I'm now the [second-largest contributor](/writing/top-oss-contributor/). My GitHub contribution graph shows 26,245 contributions this year, up from 551 in 2025.

I didn't open an IDE once this year.

## What I do

**Agents handle the code.** They write it, review it, write the tests, and run the suites. I don't read the code; I read their reports.

**I read the maintainers.** Their replies show whether a PR is going well, so I read them often.

**The PRs mostly pick themselves.** An issue qualifies when the repo has at least 100 stars, the maintainer is active, and the change is likely to merge. OSS Autopilot finds and vets those, and my attention goes to whether the criteria hold.

**My job is the factory.** The factory is OSS Autopilot plus the agents, review loops, and checks around it. I work a level above the contributions, watching how the factory performs and improving it.

**The output held up.** Of the PRs to those projects that were merged or closed this year, 87% merged. In November, the month I worked one-handed, 94% did.

**Merged is a lower bar than correct.** One of my merged Ink PRs leaked four file descriptors on every render. My own audit of the repo found it later.

## How the factory gets better

**Dogfood OSS Autopilot every day.** Real contributions are the test suite for the tool itself. Every PR is a run, and every run produces results.

**Have the agent read the results.** It looks at what merged, what closed, and what maintainers said, then proposes changes to OSS Autopilot.

**Watch the runs.** Some problems only show up live, like a step that stalls, a wrong turn, or a reply that reads off. The agent turns those into proposed fixes too.

**Turn every intervention into an automation.** When I step in by hand, the factory is missing a step. Adding that step is the next piece of work.

## The curve bent in September

The first eight months produced 154 merged PRs. September through early December produced 346. Three things drove the change. The factory kept improving, the models running it got better, and the time I could give it changed.

Merges dropped in May while I was interviewing. They stayed low through the summer after I started a new job in June. Paternity leave after our baby arrived in October gave me more time than any other stretch of the year.

## One session for every tool

The agent session replaced my IDE first. Now it's also how I reach Jira, Confluence, and GitHub, so I rarely open their web apps. One session keeps the context while the agents move between tools.

Configuration works the same way. Every app has its own menus, filters, and settings pages, and learning them stopped being part of the job. When something needs setting up, the agent works out what has to happen and then finds a way to do it itself. It uses an API when one exists and finds another route when one doesn't. The task ends with the setting changed.

## The factory is the job

Every model upgrade runs through the factory. When the models improved this fall, the same factory turned out more work that merged. A better model inside a factory you trust means more work you can ship. Inside a weak one, it means more to clean up.

That makes the factory the part worth building, and it matters more with every model release. In 2027 I want its output trustworthy without me watching, fewer loops that need me, more work running in parallel, and bigger projects handed to it.

Getting to 100 took four months. Getting to 500 took a factory.

[OSS Autopilot](https://github.com/costajohnt/oss-autopilot) is open source.
