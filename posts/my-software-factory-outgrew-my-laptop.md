---
title: "My Software Factory Outgrew My Laptop"
subtitle: "The bottleneck moved from my attention to my CPU, and then back to me"
date: 2026-12-17
readTime: 2
cover: "/assets/covers/my-software-factory-outgrew-my-laptop.png"
tags: ["ai", "coding-agents", "developer-tools", "automation"]
seoTitle: "My Software Factory Outgrew My Laptop: Running Parallel Dev Environments on a Lab VM"
seoDescription: "My agent factory spends most of its time waiting on builds and tests. Running isolated environments in parallel maxed out my laptop, so I moved them onto a lab VM."
---

I'm building a software factory at work. Agents pick up Jira cards, write the fix, review it, test it, and open the PR. It works well. Its main cost is time.

Most of that time goes to waiting. The factory does a lot of deterministic checking. It builds the app, runs the test suites, starts a real environment and clicks through the change, and it does all of that again after every fix and every round of review. That's the point, because **a check that runs every time is what makes the output trustworthy**. But one card at a time meant I spent much of my day watching builds.

So I ran more of them at once. I built a tool that runs several complete development environments side by side on my work laptop. Each one has its own app, database and ports, so **agent sessions can't step on each other, and they can't step on my work**. I could work on more cards in parallel, and test and review more PRs at the same time.

Then I hit the hardware. CPU ran out first, then memory. A few app builds at once will saturate a laptop.

Luckily, we have some compute in the lab. I built a virtual machine there just for development environments. The same tool that runs environments on my laptop now runs them there too. It powers the VM on when I need it and off when it sits idle. Now my factory runs environments on my laptop and in the lab at once.

The limit is still CPU. Two builds starting together on the lab VM still take every core. The other limit is me. Keeping track of several long-running sessions is real work.

## Where this is going

AI-assisted coding is moving to always-on machines. The laptop becomes where I steer, and the work runs somewhere else. We're pushing in that direction at work too, toward factories that run mostly on their own in the cloud, pick up Jira cards and ship software, while people decide what matters and check what comes back.

## The job is the factory

Most of my work code is in a language I'm not spending my time learning. I spend it on the factory. The cards I close and the PRs I push are a byproduct of [dogfooding the factory](/writing/500-merged-prs-no-ide/).

Every time it makes a mistake, a new capability shows up, or I see a step I could take myself out of, that's the next thing to improve. Running out of CPU was the latest one.
