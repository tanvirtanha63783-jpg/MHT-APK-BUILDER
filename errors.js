// Errors that are safe to show to the user.
class AppError extends Error {
  constructor(status, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.details = details;
  }
}

// Problems found while building the APK (bad XML, Gradle failure, etc.)
class BuildError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BuildError';
  }
}

module.exports = { AppError, BuildError };
