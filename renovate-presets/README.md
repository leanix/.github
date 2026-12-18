# Renovate Presets

This directory contains shareable Renovate configuration presets that can be used across multiple repositories in your organization. The presets can be added to the `renovate.json` file in the `extends` block.

## Available Presets

### dhi.json5

**Purpose**: Handles Docker Hardened Image version tags and distribution upgrades.

This preset first sets `rangeStrategy: "replace"` for all `dhi.io/**` Docker images, then applies three versioning rules, ordered from the shared distribution rule to the Java and Debian Base rules. The default preset lists DHI last in `extends`, so these settings override earlier inherited pinning and versioning. The default preset’s own package rules apply afterward, preserving its major-update labels and other policies. Repository-level rules can override the preset settings later.

DHI may remove an old tag while retaining its image digest. Docker can still build a digest-pinned image, but inherited `rangeStrategy: "pin"` can prevent Renovate from resolving a current version when the tag is absent from the registry. Replacement uses the version written in the Dockerfile as the starting point and permits a compatible update. Docker digest pinning remains intact; npm and other registries retain their inherited pinning policy.

One shared rule matches `dhi.io/**` and covers supported Debian and Alpine tag formats, including Node, Go, Python, Deno, Postgres, Envoy, nginx, Keycloak, Liquibase, OpenSearch, Alpine Base, and Static. One later Java rule specializes parsing for SapMachine and Eclipse Temurin on both distributions, including up to six version components and the JDK variant. One Debian Base rule handles codename tags such as `trixie-debian13-dev`.

The rules override both `versionCompatibility` and `versioning`. Debian release upgrades (for example, 13 to 14), Alpine minor release upgrades (for example, 3.23 to 3.24), and image rebuilds remain eligible. Debian and Alpine stay separate, as do runtime/development, FIPS, SFW, and JDK/runtime variants. Alpine major releases stay separate. Bare tags and other formats retain inherited versioning. Static date increments continue to be classified as major updates. These rules do not add an LTS-only policy.

The Java rule uses `loose` versioning because regex versioning has only five numeric comparison fields. DHI publishes Temurin tags such as `25.0.5.8.1.2-alpine3.24`; loose versioning compares all six numeric components and the distribution suffix. Its templated `allowedVersions` filter derives the distribution family and JDK/runtime type from the current comparison value, while `versionCompatibility` preserves variant suffixes. Regression fixtures include the five/six-part tags returned directly by DHI, and tests exercise Renovate's datasource filtering, candidate filtering, comparison, and tag reconstruction.

**Usage**:

The default preset includes this automatically. To use it independently:

```json
{
  "extends": [
    "local>leanix/.github//renovate-presets/dhi.json5"
  ]
}
```

### automerge.json5

> [!NOTE]
> This preset uses `platformAutomerge` and `automerge`. Renovate loses control over the automergeSchedule
> because Github will merge PRs as soon as all required checks have passed.
> This preset limits branch creation and updates to business hours using `schedule` and `updateNotScheduled: false`.
> GitHub can still merge already queued PRs outside this window.

**Purpose**: Enables automatic pull request merging for low-risk updates during business hours.

**Features**:

- Automatically merges minor, patch, and digest updates
- Automatically merges lock file maintenance PRs
- Operates on Berlin timezone (Europe/Berlin)
- PR creation window: Monday-Friday, 07:00-15:59
- Uses pull request automerge strategy
- Works well with merge queues enabled
- Only rebases conflicted branches (`rebaseWhen: "conflicted"`)
- Restricts updates to existing branches to their configured schedule (`updateNotScheduled: false`), so conflict rebases wait until the next scheduled window

**Prerequisites**:

- "Allow auto-merge" enabled in repository settings
- Github App "renovate-approve" installed on the repository
- Required CI workflows triggered on push to renovate's branches
- CI workflow trigger on `merge_group:` event or on push to temporary merge queue branches *(Only if Merge Queue enabled)*

**Usage**:

```json
{
  "extends": [
    "local>leanix/.github//renovate-presets/automerge.json5"
  ]
}
```

**When to use**:

- Repositories with comprehensive test coverage
- Projects where minor/patch updates are considered safe
- Teams that want to reduce PR noise for routine updates

### infrastructure-automerge.json5

> [!NOTE]
> This preset uses `platformAutomerge` and `automerge` (inherited from `automerge.json5`). Renovate loses control over the automergeSchedule
> because GitHub will merge PRs as soon as all required checks have passed.
> To apply updates during business hours this preset limits the PR creation to business hours using `schedule`.

**Purpose**: Enables automatic merging for low-risk updates in infrastructure repositories, while requiring manual review for all Terraform and Terragrunt dependency updates.

**Features**:

- Inherits all automerge behaviour from `automerge.json5`
- Disables automerge for `terraform`, `terraform-version`, `terragrunt`, and `terragrunt-version` managers
- All other dependency types (e.g. GitHub Actions, Docker) continue to automerge as normal

**Prerequisites**:

- "Allow auto-merge" enabled in repository settings
- Github App "renovate-approve" installed on the repository
- Required CI workflows triggered on push to renovate's branches
- CI workflow trigger on `merge_group:` event or on push to temporary merge queue branches *(Only if Merge Queue enabled)*

**Usage**:

```json
{
  "extends": [
    "local>leanix/.github//renovate-presets/infrastructure-automerge.json5"
  ]
}
```

**When to use**:

- Infrastructure repositories managed with Terraform or Terragrunt
- Teams that want automerge for non-infrastructure dependencies (Actions, Docker, etc.) but require manual review for provider/module/CLI version bumps

### semantic-automerge.json5

> [!NOTE]
> This preset uses `platformAutomerge`. Renovate loses control over the `automergeSchedule`
> because GitHub will merge PRs as soon as all required checks have passed.
> PR creation is limited to business hours via `schedule` to keep updates within office hours.

**Purpose**: Enables automatic pull request merging for low-risk updates during business hours, with semantic commit types applied based on dependency and file context.

**Features**:

- Automatically merges minor, patch, digest, and lock file maintenance updates
- Operates on Berlin timezone (Europe/Berlin)
- PR creation and automerge window: Monday-Friday, 8:00-15:59
- Dev dependency updates run nightly, 16:00-7:59
- Inherits `updateNotScheduled: false`; existing branches, including conflict rebases, follow the applicable schedule, keeping dev dependency branch updates outside business hours
- Semantic commit types: `chore` for workflow files and dev dependencies, `fix` for runtime dependencies
- Uses pull request automerge strategy with `rebaseWhen: "conflicted"` for merge queue compatibility

**Prerequisites**:

- "Allow auto-merge" enabled in repository settings
- GitHub App "renovate-approve" installed on the repository
- Required CI workflows triggered on push to renovate's branches
- CI workflow trigger on `merge_group:` event or on push to temporary merge queue branches *(Only if Merge Queue enabled)*

**Usage**:

```json
{
  "extends": [
    "local>leanix/.github//renovate-presets/semantic-automerge.json5"
  ]
}
```

**When to use**:

- Repositories that use semantic versioning / conventional commits and want automerge with correct commit types
- Projects where minor/patch updates are considered safe but major updates need manual review
- Teams that want dev dependency updates to run outside business hours to preserve CI capacity

### security.json5

> [!NOTE]
> This preset is part of the LeanIX renovate preset

**Purpose**: Integrates OSV (Open Source Vulnerabilities) database to enhance security monitoring.

**Features**:

- Displays OSV vulnerability alerts in the Renovate dependency dashboard
- Enables OSV vulnerability scanning for all dependencies (experimental feature)
- Provides comprehensive vulnerability information from the [OSV database](https://osv.dev/)
- Labels PRs with the CVE severity
- suffixes commits and PR title with the CVE severity

**Usage**:

```json
{
  "extends": [
    "local>leanix/.github//renovate-presets/security.json5"
  ]
}
```

**When to use**:

- All repositories that want enhanced security vulnerability detection
- Projects that need to comply with security standards
- Teams that want proactive security alerts beyond standard vulnerability databases

## Default Preset

The main [default.json](../default.json) preset in the repository root provides organization-wide defaults:

**Features**:

- Best practices configuration from Renovate
- Pin all dependencies except peer dependencies
- 5-day minimum release age for stability (with timestamp-optional fallback)
- Strict internal checks
- Custom package rules:
  - Excludes legacy Kubernetes client versions
  - Restricts Liquibase to versions below 5.0
  - Bypasses minimum release age for internal `@leanix/*` packages
  - Compares DHI application versions, distribution releases, and numeric image builds, preserving runtime/development and other image variants

**Usage**:

```json
{
  "extends": [
    "local>leanix/.github"
  ]
}
```

This automatically applies the default configuration, security preset, and DHI preset.

## Combining Presets

You can combine multiple presets to build your ideal configuration:

```json
{
  "$schema": "https://docs.renovatebot.com/renovate-schema.json",
  "extends": [
    "local>leanix/.github",
    "local>leanix/.github//renovate-presets/automerge.json5"
  ]
}
```

This example inherits the organization defaults and adds automatic pull request merging for minor, patch, digest, and lock file maintenance updates.

## Creating Custom Presets

To add a new preset:

1. Create a new `.json` or `.json5` file in this directory
2. Define your Renovate configuration options
3. Document the preset in this README
4. Reference it using: `local>leanix/.github//renovate-presets/<filename>`

## Resources

- [Renovate Documentation](https://docs.renovatebot.com/)
- [Config Presets](https://docs.renovatebot.com/config-presets/)
- [OSV Database](https://osv.dev/)
- [Shareable Config Presets](https://docs.renovatebot.com/config-presets/#github)
