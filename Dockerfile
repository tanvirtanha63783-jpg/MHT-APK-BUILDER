# Build from the folder that contains this file:  docker build -t mht-apk-builder-pro .
# The image contains: Node.js 20, OpenJDK 17, Android SDK (platform 34, build-tools 34.0.0), Gradle 8.5.
FROM node:20-bookworm

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      openjdk-17-jdk-headless wget unzip ca-certificates lib32stdc++6 lib32z1 \
 && rm -rf /var/lib/apt/lists/*

ENV JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64
ENV ANDROID_HOME=/opt/android-sdk
ENV ANDROID_SDK_ROOT=/opt/android-sdk
ENV GRADLE_HOME=/opt/gradle-8.5
ENV PATH=$PATH:$GRADLE_HOME/bin:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools

# Android command-line tools
ARG CMDLINE_TOOLS_BUILD=11076708
RUN mkdir -p $ANDROID_HOME/cmdline-tools \
 && wget -q https://dl.google.com/android/repository/commandlinetools-linux-${CMDLINE_TOOLS_BUILD}_latest.zip -O /tmp/tools.zip \
 && unzip -q /tmp/tools.zip -d $ANDROID_HOME/cmdline-tools \
 && mv $ANDROID_HOME/cmdline-tools/cmdline-tools $ANDROID_HOME/cmdline-tools/latest \
 && rm /tmp/tools.zip

# Android SDK pieces used by the generated projects (compileSdk 34)
RUN yes | sdkmanager --licenses > /dev/null \
 && sdkmanager "platform-tools" "platforms;android-34" "build-tools;34.0.0"

# Gradle (matches Android Gradle Plugin 8.2.2)
RUN wget -q https://services.gradle.org/distributions/gradle-8.5-bin.zip -O /tmp/gradle.zip \
 && unzip -q /tmp/gradle.zip -d /opt \
 && rm /tmp/gradle.zip

# Non-root user for the app and for Gradle. The SDK is owned by it so Gradle can write there.
RUN useradd -m builder \
 && mkdir -p /var/mht-storage /tmp/mht-builds \
 && chown -R builder:builder /var/mht-storage /tmp/mht-builds $ANDROID_HOME

ENV NODE_ENV=production \
    PORT=4000 \
    STORAGE_DIR=/var/mht-storage \
    GRADLE_USER_HOME=/var/mht-storage/gradle-cache \
    BUILD_TMP_DIR=/tmp/mht-builds \
    GRADLE_BIN=gradle \
    MAX_CONCURRENT_BUILDS=1

WORKDIR /app

# Install dependencies first (faster rebuilds), then copy the rest of the project
COPY package.json schema.prisma ./
RUN npm install --omit=dev --no-audit --no-fund
COPY . ./
RUN npx prisma generate --schema=schema.prisma \
 && chmod +x docker-entrypoint.sh

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/health" > /dev/null || exit 1

CMD ["sh", "docker-entrypoint.sh"]
