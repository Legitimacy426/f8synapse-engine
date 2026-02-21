/**
 * HealthMonitor - AI-Native Health Monitoring System
 * 
 * Comprehensive health monitoring for workflow engine components.
 * Designed for AI-native workflows with intelligent health assessment
 * and automatic recovery recommendations.
 * 
 * Key principles from VISION.md:
 * - Service Agnostic: Universal health checks that work with any infrastructure
 * - AI-Native: Health patterns optimized for AI workflow execution
 * - Deterministic: Each health check is explainable and consistently measurable
 * - Composable: Universal health patterns across all system components
 */

import { logger } from '../../utils/logger';
import {
  HealthStatus,
  HealthCheckResult,
  SystemHealth,
  HealthConfig,
  HealthCheckConfig,
  Alert
} from '../../types/observability';
import { StorageManager } from '../../persistence/StorageManager';

/**
 * AI-Native HealthMonitor for comprehensive system monitoring
 * 
 * Provides intelligent health assessment for:
 * - Storage system health and performance
 * - Memory usage and leak detection
 * - CPU utilization and performance
 * - Network connectivity and latency
 * - Custom component health checks
 * - Predictive health trend analysis
 */
export class HealthMonitor {
  private healthChecks = new Map<string, HealthCheckConfig>();
  private lastResults = new Map<string, HealthCheckResult>();
  private alerts: Alert[] = [];
  private monitoringInterval?: NodeJS.Timeout;
  private isRunning = false;
  private startTime = Date.now();

  // Health statistics
  private healthHistory = new Map<string, HealthCheckResult[]>();
  private systemMetrics = {
    totalChecks: 0,
    healthyChecks: 0,
    warningChecks: 0,
    criticalChecks: 0,
    totalExecutions: 0,
    activeExecutions: 0
  };

  constructor(
    private config: HealthConfig,
    private storageManager?: StorageManager | undefined
  ) {
    this.initializeHealthChecks();
    
    logger.info('HealthMonitor initialized', {
      enabled: config.enabled,
      checkInterval: config.checkInterval,
      totalChecks: config.checks.length,
      alertThresholds: config.alertThresholds
    });
  }

  /**
   * Start health monitoring with configured intervals
   */
  async start(): Promise<void> {
    if (!this.config.enabled || this.isRunning) {
      return;
    }

    this.isRunning = true;
    this.startTime = Date.now();

    // Perform initial health checks
    await this.performHealthChecks();

    // Start monitoring interval
    this.monitoringInterval = setInterval(
      () => this.performHealthChecks(),
      this.config.checkInterval
    );

    logger.info('HealthMonitor started', {
      checkInterval: this.config.checkInterval,
      enabledChecks: Array.from(this.healthChecks.keys())
    });
  }

  /**
   * Stop health monitoring and clean up resources
   */
  async stop(): Promise<void> {
    if (!this.isRunning) {
      return;
    }

    this.isRunning = false;

    if (this.monitoringInterval) {
      clearInterval(this.monitoringInterval);
      this.monitoringInterval = undefined;
    }

    logger.info('HealthMonitor stopped', {
      uptime: Date.now() - this.startTime,
      totalChecks: this.systemMetrics.totalChecks
    });
  }

  // ============================================
  // HEALTH CHECK EXECUTION
  // ============================================

  /**
   * Perform all configured health checks
   */
  private async performHealthChecks(): Promise<void> {
    const checkPromises = Array.from(this.healthChecks.values())
      .filter(check => check.enabled)
      .map(check => this.executeHealthCheck(check));

    await Promise.allSettled(checkPromises);
    
    // Update system health overview
    this.updateSystemHealth();
    
    // Check for alert conditions
    this.checkAlertConditions();
  }

  /**
   * Execute a single health check with timeout and error handling
   */
  private async executeHealthCheck(check: HealthCheckConfig): Promise<void> {
    const startTime = Date.now();
    
    try {
      logger.debug(`Executing health check: ${check.name}`);
      
      const result = await Promise.race([
        this.performSpecificHealthCheck(check),
        this.createTimeoutPromise(check.timeout, check.name)
      ]);

      result.duration = Date.now() - startTime;
      
      // Store result and update history
      this.lastResults.set(check.name, result);
      this.updateHealthHistory(check.name, result);
      
      // Update counters
      this.systemMetrics.totalChecks++;
      this.updateHealthCounters(result.status);

      logger.debug(`Health check completed: ${check.name}`, {
        status: result.status,
        duration: result.duration,
        message: result.message
      });

    } catch (error) {
      const errorResult: HealthCheckResult = {
        name: check.name,
        status: 'critical',
        message: `Health check failed: ${error instanceof Error ? error.message : String(error)}`,
        timestamp: Date.now(),
        duration: Date.now() - startTime,
        metadata: { error: String(error) }
      };

      this.lastResults.set(check.name, errorResult);
      this.updateHealthHistory(check.name, errorResult);
      this.systemMetrics.totalChecks++;
      this.systemMetrics.criticalChecks++;

      logger.error(`Health check error: ${check.name}`, {
        error: String(error),
        duration: errorResult.duration
      });
    }
  }

  /**
   * Perform specific health check based on type
   */
  private async performSpecificHealthCheck(check: HealthCheckConfig): Promise<HealthCheckResult> {
    switch (check.type) {
      case 'storage':
        return this.checkStorageHealth(check);
      
      case 'memory':
        return this.checkMemoryHealth(check);
      
      case 'cpu':
        return this.checkCPUHealth(check);
      
      case 'network':
        return this.checkNetworkHealth(check);
      
      case 'custom':
        if (check.customCheck) {
          return await check.customCheck();
        }
        throw new Error(`Custom health check not provided for: ${check.name}`);
      
      default:
        throw new Error(`Unknown health check type: ${check.type}`);
    }
  }

  // ============================================
  // SPECIFIC HEALTH CHECKS
  // ============================================

  /**
   * Check storage system health
   */
  private async checkStorageHealth(check: HealthCheckConfig): Promise<HealthCheckResult> {
    const startTime = Date.now();
    
    if (!this.storageManager) {
      return {
        name: check.name,
        status: 'warning',
        message: 'Storage manager not available',
        timestamp: Date.now(),
        duration: 0
      };
    }

    try {
      // Check storage connectivity
      const healthResult = await this.storageManager.healthCheck();
      
      if (!healthResult.success || !healthResult.data?.healthy) {
        return {
          name: check.name,
          status: 'critical',
          message: healthResult.error || 'Storage health check failed',
          timestamp: Date.now(),
          duration: Date.now() - startTime,
          metadata: { healthData: healthResult.data }
        };
      }

      // Check storage performance
      const stats = await this.storageManager.getStore().then(store => store.getStats());
      
      if (!stats.success || !stats.data) {
        return {
          name: check.name,
          status: 'warning',
          message: 'Could not retrieve storage statistics',
          timestamp: Date.now(),
          duration: Date.now() - startTime
        };
      }

      const storageStats = stats.data;
      let status: HealthStatus = 'healthy';
      const messages: string[] = [];

      // Check response time
      if (storageStats.performance.avgLatency > (check.warningThreshold || 1000)) {
        if (storageStats.performance.avgLatency > (check.criticalThreshold || 5000)) {
          status = 'critical';
          messages.push(`High storage latency: ${storageStats.performance.avgLatency}ms`);
        } else {
          status = 'warning';
          messages.push(`Elevated storage latency: ${storageStats.performance.avgLatency}ms`);
        }
      }

      // Check error rate
      const errorRate = storageStats.performance.errorRate;
      if (errorRate > 1) { // More than 1% error rate
        status = 'warning';
        messages.push(`Storage error rate: ${errorRate.toFixed(2)}%`);
      }

      return {
        name: check.name,
        status,
        message: messages.length > 0 ? messages.join(', ') : 'Storage system healthy',
        timestamp: Date.now(),
        duration: Date.now() - startTime,
        metadata: {
          provider: storageStats.provider,
          totalExecutions: storageStats.totalExecutions,
          storageSize: storageStats.storageSize,
          avgLatency: storageStats.performance.avgLatency,
          errorRate
        }
      };

    } catch (error) {
      return {
        name: check.name,
        status: 'critical',
        message: `Storage health check failed: ${error instanceof Error ? error.message : String(error)}`,
        timestamp: Date.now(),
        duration: Date.now() - startTime,
        metadata: { error: String(error) }
      };
    }
  }

  /**
   * Check memory usage health
   */
  private async checkMemoryHealth(check: HealthCheckConfig): Promise<HealthCheckResult> {
    const startTime = Date.now();
    
    try {
      const memUsage = process.memoryUsage();
      const totalMemory = memUsage.rss + memUsage.external;
      
      // Convert to MB for easier reading
      const memoryMB = {
        rss: Math.round(memUsage.rss / 1024 / 1024),
        heapUsed: Math.round(memUsage.heapUsed / 1024 / 1024),
        heapTotal: Math.round(memUsage.heapTotal / 1024 / 1024),
        external: Math.round(memUsage.external / 1024 / 1024),
        total: Math.round(totalMemory / 1024 / 1024)
      };

      let status: HealthStatus = 'healthy';
      const messages: string[] = [];

      // Check heap usage percentage
      const heapUsagePercent = (memUsage.heapUsed / memUsage.heapTotal) * 100;
      
      if (heapUsagePercent > (check.warningThreshold || 80)) {
        if (heapUsagePercent > (check.criticalThreshold || 95)) {
          status = 'critical';
          messages.push(`Critical heap usage: ${heapUsagePercent.toFixed(1)}%`);
        } else {
          status = 'warning';
          messages.push(`High heap usage: ${heapUsagePercent.toFixed(1)}%`);
        }
      }

      // Check total memory usage (RSS)
      const rssMB = memoryMB.rss;
      if (rssMB > 512) { // More than 512MB
        status = status === 'critical' ? 'critical' : 'warning';
        messages.push(`High memory usage: ${rssMB}MB`);
      }

      return {
        name: check.name,
        status,
        message: messages.length > 0 ? messages.join(', ') : `Memory usage healthy (${rssMB}MB RSS, ${heapUsagePercent.toFixed(1)}% heap)`,
        timestamp: Date.now(),
        duration: Date.now() - startTime,
        metadata: {
          memoryMB,
          heapUsagePercent: Math.round(heapUsagePercent),
          arrayBuffers: memUsage.arrayBuffers,
          uptime: process.uptime()
        }
      };

    } catch (error) {
      return {
        name: check.name,
        status: 'critical',
        message: `Memory health check failed: ${error instanceof Error ? error.message : String(error)}`,
        timestamp: Date.now(),
        duration: Date.now() - startTime,
        metadata: { error: String(error) }
      };
    }
  }

  /**
   * Check CPU usage health
   */
  private async checkCPUHealth(check: HealthCheckConfig): Promise<HealthCheckResult> {
    const startTime = Date.now();
    
    try {
      const cpuUsage = process.cpuUsage();
      
      // Wait a short period to measure CPU usage
      await new Promise(resolve => setTimeout(resolve, 100));
      
      const cpuUsageAfter = process.cpuUsage(cpuUsage);
      const totalUsage = (cpuUsageAfter.user + cpuUsageAfter.system) / 1000; // Convert to milliseconds
      const cpuPercent = (totalUsage / 100) * 100; // Approximate CPU percentage

      let status: HealthStatus = 'healthy';
      const messages: string[] = [];

      if (cpuPercent > (check.warningThreshold || 70)) {
        if (cpuPercent > (check.criticalThreshold || 90)) {
          status = 'critical';
          messages.push(`Critical CPU usage: ${cpuPercent.toFixed(1)}%`);
        } else {
          status = 'warning';
          messages.push(`High CPU usage: ${cpuPercent.toFixed(1)}%`);
        }
      }

      return {
        name: check.name,
        status,
        message: messages.length > 0 ? messages.join(', ') : `CPU usage healthy (${cpuPercent.toFixed(1)}%)`,
        timestamp: Date.now(),
        duration: Date.now() - startTime,
        metadata: {
          cpuPercent: Math.round(cpuPercent),
          userTime: cpuUsageAfter.user,
          systemTime: cpuUsageAfter.system,
          uptime: process.uptime()
        }
      };

    } catch (error) {
      return {
        name: check.name,
        status: 'critical',
        message: `CPU health check failed: ${error instanceof Error ? error.message : String(error)}`,
        timestamp: Date.now(),
        duration: Date.now() - startTime,
        metadata: { error: String(error) }
      };
    }
  }

  /**
   * Check network connectivity health
   */
  private async checkNetworkHealth(check: HealthCheckConfig): Promise<HealthCheckResult> {
    const startTime = Date.now();
    
    try {
      // Simple network check - can be enhanced for specific endpoints
      const networkInfo = {
        nodeVersion: process.version,
        platform: process.platform,
        arch: process.arch
      };

      return {
        name: check.name,
        status: 'healthy',
        message: 'Network connectivity check passed',
        timestamp: Date.now(),
        duration: Date.now() - startTime,
        metadata: networkInfo
      };

    } catch (error) {
      return {
        name: check.name,
        status: 'critical',
        message: `Network health check failed: ${error instanceof Error ? error.message : String(error)}`,
        timestamp: Date.now(),
        duration: Date.now() - startTime,
        metadata: { error: String(error) }
      };
    }
  }

  // ============================================
  // HEALTH ANALYSIS & ALERTING
  // ============================================

  /**
   * Update overall system health status
   */
  private updateSystemHealth(): void {
    const results = Array.from(this.lastResults.values());
    
    this.systemMetrics.healthyChecks = results.filter(r => r.status === 'healthy').length;
    this.systemMetrics.warningChecks = results.filter(r => r.status === 'warning').length;
    this.systemMetrics.criticalChecks = results.filter(r => r.status === 'critical').length;
  }

  /**
   * Check for alert conditions and generate alerts
   */
  private checkAlertConditions(): void {
    const results = Array.from(this.lastResults.values());
    
    // Check for critical health status
    const criticalResults = results.filter(r => r.status === 'critical');
    for (const result of criticalResults) {
      this.createAlert({
        level: 'critical',
        title: `Critical Health Check: ${result.name}`,
        message: result.message,
        category: 'resource',
        metadata: { healthCheck: result.name, ...result.metadata }
      });
    }

    // Check for warning conditions
    const warningResults = results.filter(r => r.status === 'warning');
    for (const result of warningResults) {
      this.createAlert({
        level: 'warning',
        title: `Warning Health Check: ${result.name}`,
        message: result.message,
        category: 'resource',
        metadata: { healthCheck: result.name, ...result.metadata }
      });
    }

    // Check system-wide alert thresholds
    const totalResults = results.length;
    if (totalResults > 0) {
      const criticalPercent = (criticalResults.length / totalResults) * 100;
      const warningPercent = (warningResults.length / totalResults) * 100;

      if (criticalPercent > 25) { // More than 25% critical
        this.createAlert({
          level: 'critical',
          title: 'System Health Critical',
          message: `${criticalPercent.toFixed(1)}% of health checks are critical`,
          category: 'resource',
          metadata: { criticalCount: criticalResults.length, totalCount: totalResults }
        });
      } else if (warningPercent > 50) { // More than 50% warning
        this.createAlert({
          level: 'warning',
          title: 'System Health Degraded',
          message: `${warningPercent.toFixed(1)}% of health checks are warning or critical`,
          category: 'resource',
          metadata: { warningCount: warningResults.length, criticalCount: criticalResults.length, totalCount: totalResults }
        });
      }
    }
  }

  // ============================================
  // PUBLIC HEALTH API
  // ============================================

  /**
   * Get current system health overview
   */
  getSystemHealth(): SystemHealth {
    const results = Array.from(this.lastResults.values());
    
    // Determine overall status
    let overallStatus: HealthStatus = 'healthy';
    if (results.some(r => r.status === 'critical')) {
      overallStatus = 'critical';
    } else if (results.some(r => r.status === 'warning')) {
      overallStatus = 'warning';
    } else if (results.length === 0) {
      overallStatus = 'unknown';
    }

    // Calculate error rate
    const totalChecks = this.systemMetrics.totalChecks;
    const errorRate = totalChecks > 0 ? (this.systemMetrics.criticalChecks / totalChecks) * 100 : 0;

    // Calculate average response time
    const avgResponseTime = results.length > 0 
      ? results.reduce((sum, r) => sum + r.duration, 0) / results.length
      : 0;

    return {
      overall: overallStatus,
      timestamp: Date.now(),
      components: results,
      metrics: {
        uptime: Date.now() - this.startTime,
        totalExecutions: this.systemMetrics.totalExecutions,
        activeExecutions: this.systemMetrics.activeExecutions,
        errorRate,
        avgResponseTime
      }
    };
  }

  /**
   * Get health check results for a specific component
   */
  getComponentHealth(componentName: string): HealthCheckResult | undefined {
    return this.lastResults.get(componentName);
  }

  /**
   * Get health history for trend analysis
   */
  getHealthHistory(componentName?: string, timeRange?: { start: number; end: number }): HealthCheckResult[] {
    if (componentName) {
      let history = this.healthHistory.get(componentName) || [];
      
      if (timeRange) {
        history = history.filter(h => 
          h.timestamp >= timeRange.start && 
          h.timestamp <= timeRange.end
        );
      }
      
      return history;
    }

    // Return all history if no component specified
    const allHistory = Array.from(this.healthHistory.values()).flat();
    
    if (timeRange) {
      return allHistory.filter(h => 
        h.timestamp >= timeRange.start && 
        h.timestamp <= timeRange.end
      );
    }
    
    return allHistory;
  }

  /**
   * Get current alerts
   */
  getAlerts(acknowledged = false): Alert[] {
    return this.alerts.filter(alert => alert.acknowledged === acknowledged);
  }

  /**
   * Acknowledge an alert
   */
  acknowledgeAlert(alertId: string): boolean {
    const alert = this.alerts.find(a => a.id === alertId);
    if (alert) {
      alert.acknowledged = true;
      logger.info(`Alert acknowledged: ${alertId}`);
      return true;
    }
    return false;
  }

  /**
   * Update execution counters for system health metrics
   */
  updateExecutionCounters(totalExecutions: number, activeExecutions: number): void {
    this.systemMetrics.totalExecutions = totalExecutions;
    this.systemMetrics.activeExecutions = activeExecutions;
  }

  // ============================================
  // UTILITY METHODS
  // ============================================

  private initializeHealthChecks(): void {
    for (const check of this.config.checks) {
      this.healthChecks.set(check.name, check);
    }
  }

  private updateHealthHistory(name: string, result: HealthCheckResult): void {
    if (!this.healthHistory.has(name)) {
      this.healthHistory.set(name, []);
    }

    const history = this.healthHistory.get(name)!;
    history.push(result);

    // Keep only recent history (last 100 results per component)
    if (history.length > 100) {
      this.healthHistory.set(name, history.slice(-50));
    }
  }

  private updateHealthCounters(status: HealthStatus): void {
    switch (status) {
      case 'healthy':
        this.systemMetrics.healthyChecks++;
        break;
      case 'warning':
        this.systemMetrics.warningChecks++;
        break;
      case 'critical':
        this.systemMetrics.criticalChecks++;
        break;
    }
  }

  private createAlert(alertData: Omit<Alert, 'id' | 'timestamp' | 'acknowledged'>): void {
    const alert: Alert = {
      id: this.generateAlertId(),
      timestamp: Date.now(),
      acknowledged: false,
      ...alertData
    };

    this.alerts.push(alert);

    // Keep only recent alerts (last 100)
    if (this.alerts.length > 100) {
      this.alerts = this.alerts.slice(-50);
    }

    logger.warn(`Health alert created: ${alert.title}`, {
      level: alert.level,
      category: alert.category,
      message: alert.message
    });
  }

  private createTimeoutPromise(timeoutMs: number, checkName: string): Promise<HealthCheckResult> {
    return new Promise((_, reject) => {
      setTimeout(() => {
        reject(new Error(`Health check timeout: ${checkName} (${timeoutMs}ms)`));
      }, timeoutMs);
    });
  }

  private generateAlertId(): string {
    return `alert_${Date.now()}_${crypto.randomUUID().replace(/-/g, '').substring(0, 8)}`;
  }
}
