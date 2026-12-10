// Jenkinsfile — multibranch pipeline for arcana-vue
// Adapted from legacy vue-app-pipeline XML config.
//
// Key differences from the legacy XML-embedded script:
//   * `checkout scm` (no hardcoded branch=main)        — supports every branch + every PR
//   * `pollSCM` trigger removed                        — Jenkins multibranch + GitHub webhook drive triggers
//   * `dir("${env.PROJECTS_DIR}/arcana-vue")` blocks REMOVED — multibranch uses workspace root
//   * "Push to Registry" + "Arch Qube Metrics" gated   — only main pushes to registry; PR builds stay local
//   * SonarQube gets pullrequest.* params on PRs       — PR-decoration in Sonar UI

pipeline {
    agent any

    options {
        timeout(time: 30, unit: 'MINUTES')
        buildDiscarder(logRotator(numToKeepStr: '20', artifactNumToKeepStr: '1'))
        // PR builds: a newer push aborts the older build (frees executors + locks; Renovate PRs stacked 5 builds 2026-12-09).
        // main / release branches: abortPrevious=false -> queue, never cut a release/sign/push midway.
        disableConcurrentBuilds(abortPrevious: env.CHANGE_ID != null)
        timestamps()
    }

    environment {
        APP_NAME  = "vue-app"
        REGISTRY  = "localhost:5000"
        IMAGE_TAG = "${REGISTRY}/arcana/${APP_NAME}"
        VERSION   = "1.0.0"
    }

    stages {
        stage("Checkout") {
            steps {
                checkout scm
                sh 'git log -1 --oneline'
                script {
                    echo "Branch: ${env.BRANCH_NAME ?: 'unknown'}"
                    echo "PR: ${env.CHANGE_ID ?: 'no'} (target: ${env.CHANGE_TARGET ?: 'n/a'})"
                }
            }
        }

        stage("Cleanup Old Images") {
            steps {
                sh '''
                    # keep only the previous build image (layer cache); the
                    # registry holds every build-N tag durably
                    docker images --format '{{.Repository}}:{{.Tag}}' \
                        | grep -E "^${IMAGE_TAG}:build-[0-9]+$" \
                        | sed 's/.*:build-//' | sort -rn | tail -n +2 \
                        | sed "s|^|${IMAGE_TAG}:build-|" \
                        | xargs -r docker rmi 2>/dev/null || true
                    # Stop leftover test containers
                    docker compose -f docker-compose.test.yml down \
                        --remove-orphans 2>/dev/null || true
                '''
            }
        }

        stage("Docker Compose Build") {
            steps {
                sh "VERSION=${VERSION} docker compose -f docker-compose.ci.yml build"
                sh "docker tag localhost:5000/arcana/${APP_NAME}:${VERSION} ${IMAGE_TAG}:build-${BUILD_NUMBER}"
            }
        }

        stage("Unit Tests") {
            steps {
                // Run in a NAMED (not --rm) container so coverage can be copied out
                // afterwards. Under DinD the compose bind mount resolves to a stray
                // host path the Jenkins workspace never sees, so the lcov report is
                // streamed back via `docker cp` instead — that lands it in the
                // workspace where the SonarQube scanner reads coverage/lcov.info.
                // The container exit code (vitest's) propagates so a test failure
                // fails this stage.
                sh '''
                    # Container name must be unique per concurrent build on the SHARED
                    # daemon. BUILD_NUMBER alone is per-branch in multibranch, so build #1
                    # of PR-25 / PR-24 / main all collide on "vue-app-test-1". Fold the
                    # (slash-sanitised) BRANCH_NAME in so the name is branch-unique too,
                    # mirroring the already-unique compose project namespace.
                    CNAME="vue-app-test-$(printf '%s' "${BRANCH_NAME}-${BUILD_NUMBER}" | tr -c 'a-zA-Z0-9_.-' '-')"
                    docker rm -f "${CNAME}" 2>/dev/null || true
                    # Jenkins runs this with `sh -e`: a bare failing command would abort the
                    # script before the cleanup below, and the old `rc=$?` line after it was dead
                    # code. Capture the exit code explicitly so vitest's failure (tests or the
                    # coverage thresholds in vitest.config.ts) is what `exit $rc` returns.
                    rc=0
                    docker compose -f docker-compose.test.yml run --name "${CNAME}" --build test || rc=$?
                    rm -rf coverage && mkdir -p coverage
                    docker cp "${CNAME}":/app/coverage/. coverage/ 2>/dev/null || true
                    docker rm -f "${CNAME}" 2>/dev/null || true
                    exit $rc
                '''
            }
        }

        stage("SonarQube Analysis") {
            steps {
                withSonarQubeEnv('SonarQube') {
                        // SonarQube Community Build rejects sonar.pullrequest.*
                        // (Developer Edition feature), so PR builds run a plain
                        // scan without GitHub PR decoration. Quality issues
                        // still surface — just not attached to the PR in the UI.
                        sh """sonar-scanner \
                          -Dsonar.projectKey=vue-app \
                          -Dsonar.projectName="Vue App" \
                          -Dsonar.sources=src \
                          -Dsonar.exclusions=node_modules/**,dist/** \
                          -Dsonar.scm.disabled=true \
                          -Dsonar.javascript.lcov.reportPaths=coverage/lcov.info"""
                        // Community Build has no webhook waitForQualityGate(); poll the CE task
                        // named in report-task.txt, then read the quality-gate by analysisId.
                        sh '''
                            set -e
                            TOKEN="${SONAR_AUTH_TOKEN:-$SONAR_TOKEN}"
                            RT=.scannerwork/report-task.txt
                            [ -f "$RT" ] || { echo "report-task.txt missing"; exit 1; }
                            CE_TASK_ID=$(grep '^ceTaskId=' "$RT" | cut -d= -f2-)
                            ANALYSIS_ID=""
                            for i in $(seq 1 60); do
                                RESP=$(curl -s -u "$TOKEN:" "$SONAR_HOST_URL/api/ce/task?id=$CE_TASK_ID")
                                ST=$(echo "$RESP" | grep -o '"status":"[A-Z_]*"' | head -1 | cut -d'"' -f4)
                                echo "  CE status: ${ST:-?} (try $i)"
                                if [ "$ST" = "SUCCESS" ]; then ANALYSIS_ID=$(echo "$RESP" | grep -o '"analysisId":"[^"]*"' | head -1 | cut -d'"' -f4); break;
                                elif [ "$ST" = "FAILED" ] || [ "$ST" = "CANCELED" ]; then echo "CE $ST"; exit 1; fi
                                sleep 5
                            done
                            [ -n "$ANALYSIS_ID" ] || { echo "CE timeout"; exit 1; }
                            GATE=$(curl -s -u "$TOKEN:" "$SONAR_HOST_URL/api/qualitygates/project_status?analysisId=$ANALYSIS_ID")
                            GST=$(echo "$GATE" | grep -o '"status":"[A-Z]*"' | head -1 | cut -d'"' -f4)
                            echo "Quality gate: ${GST:-UNKNOWN}"
                            if [ "$GST" != "OK" ]; then echo "$GATE"; exit 1; fi
                        '''
                }
            }
        }

        stage("Safe Qube") {
            // safe-qube (jrjohn/arcana-safe-qube): secrets, dependency CVEs, container/IaC config and
            // Arcana rules. BLOCKING MODE (P3): critical = build fails; below threshold only = UNSTABLE;
            // the report is archived either way. Same DinD-safe shape as Architecture Qube below.
            steps {
                withCredentials([usernamePassword(credentialsId: 'github-credentials', usernameVariable: 'SQ_GH_USER', passwordVariable: 'GITHUB_TOKEN')]) {
                script {
                    def sqRc = sh(returnStatus: true, script: """
                        SQ="arcana-safe-qube-\$(printf '%s' "\${BRANCH_NAME}-\${BUILD_NUMBER}" | tr -c 'A-Za-z0-9_.-' '-')"
                        trap 'docker rm -fv "\$SQ" >/dev/null 2>&1 || true' EXIT
                        docker rm -fv "\$SQ" 2>/dev/null || true
                        # Pinned in tools/safe-qube.version; NO :latest fallback (an unpinned image would
                        # change the verdict without a commit here).
                        SQ_IMG="arcana.boo/arcana/safe-qube:\$(tr -d '[:space:]' < tools/safe-qube.version)"
                        docker image inspect "\$SQ_IMG" >/dev/null 2>&1 || docker pull -q "\$SQ_IMG" >/dev/null \\
                            || { echo "\$SQ_IMG not pullable — NOT a pass"; exit 1; }
                        docker create --name "\$SQ" -v /src -v /output "\$SQ_IMG" \\
                            scan /src --framework vue --ci --format json,markdown,sarif,pr-comment -o /output >/dev/null
                        tar --exclude=./.git --exclude=./target --exclude=./node_modules --exclude=./build \\
                            --exclude=./.gradle --exclude=./coverage --exclude=./.scannerwork \\
                            --exclude=./arch-qube-reports --exclude=./safe-qube-reports \\
                            -C . -cf - . | docker cp - "\$SQ":/src
                        set +e
                        docker start -a "\$SQ"
                        SQ_RC=\$?
                        set -e
                        mkdir -p safe-qube-reports
                        docker cp "\$SQ":/output/. safe-qube-reports/ 2>/dev/null || true
                        # PR builds: one summary comment on the PR (edited on each build). Token via env NAME only.
                        if [ -n "\${CHANGE_ID:-}" ]; then
                            SQ_REPO=\$(printf '%s' "\${CHANGE_URL:-}" | sed -E 's#https://github.com/([^/]+/[^/]+)/pull/.*#\\1#')
                            docker run --rm -e GITHUB_TOKEN --volumes-from "\$SQ" "\$SQ_IMG" \\
                                pr-comment /output/safe-qube-pr-comment.md --repo "\$SQ_REPO" --pr "\$CHANGE_ID" || true
                        fi
                        exit \$SQ_RC
                    """)
                    archiveArtifacts artifacts: 'safe-qube-reports/**', allowEmptyArchive: true
                    // BLOCKING (P3): a critical finding, or a scan that could not run, fails the build;
                    // below threshold without a critical is a warning (UNSTABLE). Exit codes: safe-qube 0.6.0.
                    if (sqRc == 3) {
                        // stage-only warning: a build marked UNSTABLE is reported to GitHub as a FAILED check
                        catchError(buildResult: 'SUCCESS', stageResult: 'UNSTABLE') {
                            error('safe-qube: below threshold (no critical) — see safe-qube-reports')
                        }
                    } else if (sqRc != 0) {
                        error("safe-qube: critical finding or scan failure (exit ${sqRc}) — see safe-qube-reports")
                    }
                }
                }
            }
        }

        stage("Architecture Qube") {
            steps {
                // Blocking architecture gate at --threshold 90. The old `-v $(pwd):/project`
                // bind mount is empty under DinD (the Jenkins workspace is a named volume the
                // host daemon sees at a different path), so arch-qube scanned nothing. Instead
                // create the container with anonymous volumes and stream the source in via
                // `tar | docker cp`, then copy the report out. `--ci` exits non-zero if < 90.
                sh '''
                    # Branch in the name: BUILD_NUMBER restarts at 1 on every branch, so two branches building
                    # at once used the same name and one's `docker rm -f` deleted the other's container
                    # (arcana-ios PR-14/PR-15, 2026-09-30: "destination ...:/src must be a directory").
                    AQ="arcana-arch-qube-vue-$(printf '%s' "${BRANCH_NAME}-${BUILD_NUMBER}" | tr -c 'A-Za-z0-9_.-' '-')"
                    docker rm -f "$AQ" 2>/dev/null || true
                    # Version pinned in tools/arch-qube.version (shared with tools/arch-check.sh).
                    # Public ghcr image first, then the private registry. Never :latest — an
                    # unpinned scanner already turned another template's CI red overnight.
                    AQV="$(tr -d '[:space:]' < tools/arch-qube.version)"
                    AQ_IMAGE=""
                    for cand in "ghcr.io/jrjohn/arch-qube:${AQV}" "arcana.boo/arcana/arch-qube:${AQV}"; do
                        if docker image inspect "$cand" >/dev/null 2>&1 || docker pull -q "$cand" >/dev/null 2>&1; then
                            AQ_IMAGE="$cand"; break
                        fi
                    done
                    [ -n "$AQ_IMAGE" ] || { echo "arch-qube ${AQV} not pullable from ghcr.io or arcana.boo — cannot check (NOT a pass)"; exit 2; }
                    docker create --name "$AQ" --network devops_default \
                        -v /src -v /output \
                        "$AQ_IMAGE" \
                        scan /src --framework vue --no-ai --ci \
                        --format json,markdown -o /output --threshold 90 || exit 1
                    tar --exclude=./.git --exclude=./node_modules --exclude=./dist \
                        --exclude=./coverage --exclude=./arch-qube-reports -C . -cf - . \
                        | docker cp - "$AQ":/src || exit 1
                    AQ_RC=0
                    docker start -a "$AQ" || AQ_RC=$?   # capture under sh -e so the report is still copied out
                    mkdir -p arch-qube-reports
                    docker cp "$AQ":/output/. arch-qube-reports/ 2>/dev/null || true
                    docker rm -f "$AQ" 2>/dev/null || true
                    exit $AQ_RC
                '''
            }
        }

        stage("Image Info") {
            steps {
                sh "docker images --format 'table {{.Repository}}:{{.Tag}}\\t{{.Size}}' | grep ${APP_NAME} || true"
            }
        }

        stage("Strict Console Check") {
            // L2 strict gate — fail build on any forbidden transient/error pattern in console.
            // Patterns are infra-level signals we never want to treat as "green":
            // network drops, OOM, dead daemons, missing tags, missing CLIs, k8s timeouts.
            // Build-domain quality (test failures, sonar quality gate) is enforced by L1
            // (catchError UNSTABLE removal — stage exits propagate).
            steps {
                script {
                    def lines = currentBuild.rawBuild.getLog(20000)
                    def log = lines.join('\n')
                    def forbidden = [
                        'Broken pipe',
                        'Could not connect to Kotlin compile daemon',
                        'Using fallback strategy: Compile without Kotlin daemon',
                        'Remote host terminated the handshake',
                        'tag does not exist',
                        'docker: command not found',
                        'failed to extract layer',
                        'OutOfMemoryError',
                        'Connection refused',
                        'timed out waiting for the condition on pods',
                        'failed to copy: httpReadSeeker'
                    ]
                    def hits = forbidden.findAll { p -> log.contains(p) }
                    if (hits) {
                        error "STRICT CHECK FAIL — forbidden console patterns: ${hits.join(', ')}"
                    } else {
                        echo "STRICT CHECK PASS — no forbidden console patterns in ${lines.size()} log lines"
                    }
                }
            }
        }

        stage("Push to Registry") {
            // Only push from main branch builds. PR builds keep the image local
            // for tests but don't pollute the registry with PR tags.
            when { branch 'main' }
            steps {
                sh "docker push ${IMAGE_TAG}:${VERSION}"
                sh "docker push ${IMAGE_TAG}:build-${BUILD_NUMBER}"
            }
        }

        // Supply chain: sign what was just pushed, BY DIGEST (a tag can be re-pointed;
        // a digest cannot), key-pair cosign, no Rekor upload (private registry, offline
        // verify). Then verify against the COMMITTED public key deployment/cosign.pub
        // (not one derived from the private key) - that verify is a hard gate: if it
        // fails the build fails, so nothing is ever deployed from an image this repo's
        // published key cannot vouch for. Missing credentials -> UNSTABLE (observe mode),
        // never a silent green. Template: arcana-cloud-rust docs/image-signing.md.
        stage("Sign Image") {
            when { branch 'main' }
            environment {
                COSIGN_IMAGE = "gcr.io/projectsigstore/cosign:v2.4.1@sha256:b03690aa52bfe94054187142fba24dc54137650682810633901767d8a3e15b31"
            }
            steps {
                script {
                    try {
                        withCredentials([
                            file(credentialsId: 'cosign-private-key', variable: 'COSIGN_KEY_FILE'),
                            string(credentialsId: 'cosign-password', variable: 'COSIGN_PASSWORD')
                        ]) {
                            sh '''
                                set -eu
                                REF=$(docker inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "${IMAGE_TAG}:${VERSION}" | grep "^${IMAGE_TAG}@sha256:" | head -1 || true)
                                [ -n "$REF" ] || { echo "no registry digest for ${IMAGE_TAG}:${VERSION}"; exit 1; }
                                echo "signing $REF"
                                # cosign image is distroless (no shell) and this DinD agent has no
                                # workspace bind mounts: ship the key in as a tar via docker cp.
                                KD=$(mktemp -d); trap 'rm -rf "$KD"' EXIT
                                mkdir "$KD/k"; cp "$COSIGN_KEY_FILE" "$KD/k/cosign.key"; chmod 755 "$KD/k"; chmod 644 "$KD/k/cosign.key"
                                cp deployment/cosign.pub "$KD/k/cosign.pub"; chmod 644 "$KD/k/cosign.pub"
                                cosign() {
                                    C=$(docker create --network host -e COSIGN_PASSWORD "$COSIGN_IMAGE" "$@")
                                    rc=0
                                    { tar --no-xattrs -C "$KD" -cf - k | docker cp - "$C":/; } || rc=$?
                                    [ $rc -ne 0 ] || docker start -a "$C" || rc=$?
                                    docker rm -f "$C" >/dev/null 2>&1 || true
                                    return $rc
                                }
                                cosign sign --yes --tlog-upload=false --key /k/cosign.key "$REF"
                                # hard gate: must verify with the committed deployment/cosign.pub
                                cosign verify --insecure-ignore-tlog=true --key /k/cosign.pub "$REF" >/dev/null \
                                    || { echo "SIGNATURE GATE FAILED: $REF does not verify against deployment/cosign.pub"; exit 1; }
                                echo "verified signature on $REF against deployment/cosign.pub"
                            '''
                        }
                    } catch (org.jenkinsci.plugins.credentialsbinding.impl.CredentialNotFoundException e) {
                        unstable("image NOT signed: Jenkins credentials cosign-private-key / cosign-password missing (observe mode)")
                    }
                }
            }
        }

        stage("Arch Qube Metrics") {
            // Metrics script writes to shared report dir, only run for main.
            when { branch 'main' }
            steps {
                catchError(buildResult: 'SUCCESS', stageResult: 'SUCCESS') {
                    sh "bash /data/projects/_scripts/arch-qube-metrics.sh \$(pwd) arcana-vue || true"
                }
            }
        }
    }

    post {
        success {
            echo "Pipeline SUCCESS - ${APP_NAME}:${VERSION} branch=${env.BRANCH_NAME ?: '?'} pr=${env.CHANGE_ID ?: 'no'}"
            sh '''
                # self-clean: keep only THIS build's image locally; previous
                # build-N tags stay pullable from the registry
                docker images --format '{{.Repository}}:{{.Tag}}' \
                    | grep -E "^${IMAGE_TAG}:build-[0-9]+$" \
                    | grep -v ":build-${BUILD_NUMBER}$" \
                    | xargs -r docker rmi 2>/dev/null || true
            '''
        }
        failure { echo "Pipeline FAILED - branch=${env.BRANCH_NAME ?: '?'} pr=${env.CHANGE_ID ?: 'no'}" }
        always  { echo "Build number ${BUILD_NUMBER} done" }
    }
}
