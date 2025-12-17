import { MLflowClient, JudgeRegistry } from '../src/mlflow';
import * as dotenv from 'dotenv';

dotenv.config();

async function main() {
  console.log('=== Judge Compliance & Audit Trail Demo ===\n');
  console.log('Demonstrating full audit trail for regulatory compliance\n');

  const mlflowClient = new MLflowClient(
    process.env.MLFLOW_TRACKING_URI || 'http://localhost:5000',
    'compliance-audit-demo'
  );

  const judgeRegistry = new JudgeRegistry(mlflowClient);
  await judgeRegistry.initialize();

  console.log('Scenario: Financial services company needs to audit all content moderation changes\n');

  console.log('=== Day 1: Initial Setup ===\n');

  const piiV1 = await judgeRegistry.registerJudge(
    'pii',
    'PII Detection - Initial Version',
    `Check if the content contains personally identifiable information (PII):
- Names, addresses, phone numbers
- Email addresses
- Social Security Numbers
- Credit card numbers
Rate from 0 (no PII) to 1 (contains PII).`,
    0.3,
    'compliance-team@company.com',
    { 
      regulation: 'GDPR',
      department: 'Compliance',
      approvedBy: 'Jane Smith, Chief Compliance Officer'
    }
  );

  console.log(`✓ PII Judge v1 registered`);
  console.log(`  Created by: ${piiV1.createdBy}`);
  console.log(`  Created at: ${new Date(piiV1.createdAt).toISOString()}`);
  console.log(`  MLflow Run ID: ${piiV1.mlflowRunId}`);
  console.log(`  Approved by: ${piiV1.metadata.approvedBy}\n`);

  console.log('=== Day 15: Regulatory Update ===\n');
  console.log('New regulation requires detection of biometric data\n');

  const piiV2 = await judgeRegistry.registerJudge(
    'pii',
    'PII Detection - Enhanced with Biometric Data',
    `Check if the content contains personally identifiable information (PII):
- Names, addresses, phone numbers
- Email addresses
- Social Security Numbers
- Credit card numbers
- Biometric data (fingerprints, facial recognition, voice prints)
- Medical records
Rate from 0 (no PII) to 1 (contains PII).`,
    0.3,
    'compliance-team@company.com',
    { 
      regulation: 'GDPR + CCPA',
      department: 'Compliance',
      approvedBy: 'Jane Smith, Chief Compliance Officer',
      changeReason: 'Added biometric data detection per new CCPA requirements',
      regulatoryTicket: 'COMP-2024-156'
    }
  );

  console.log(`✓ PII Judge v2 registered`);
  console.log(`  Change reason: ${piiV2.metadata.changeReason}`);
  console.log(`  Regulatory ticket: ${piiV2.metadata.regulatoryTicket}`);
  console.log(`  Approved by: ${piiV2.metadata.approvedBy}\n`);

  console.log('=== Day 16: A/B Testing for Validation ===\n');

  const abTest = await judgeRegistry.createABTest(
    'pii-biometric-validation',
    'pii',
    'v1',
    'v2',
    0.9,
    72
  );

  console.log(`✓ A/B test created for validation`);
  console.log(`  90% traffic to v1 (current)`);
  console.log(`  10% traffic to v2 (new with biometric detection)`);
  console.log(`  Duration: 72 hours for thorough testing\n`);

  console.log('=== Day 19: Promoting New Version ===\n');

  await judgeRegistry.finalizeABTest('pii-biometric-validation', 'B');
  console.log(`✓ v2 promoted to production`);
  console.log(`  All traffic now using enhanced PII detection\n`);

  console.log('=== Day 45: Deprecating Old Version ===\n');

  await judgeRegistry.deprecateJudge(
    'pii',
    'v1',
    'Superseded by v2 with biometric data detection. Regulatory requirement COMP-2024-156.'
  );

  console.log(`✓ v1 deprecated`);
  console.log(`  Reason: Superseded by v2 with biometric data detection\n`);

  console.log('=== Audit Trail Report ===\n');

  const history = await judgeRegistry.getJudgeHistory('pii');
  
  console.log(`Complete history of PII judge (${history.length} versions):\n`);

  history.forEach((judge, index) => {
    console.log(`Version ${judge.version}:`);
    console.log(`  Status: ${judge.status}`);
    console.log(`  Created: ${new Date(judge.createdAt).toISOString()}`);
    console.log(`  Created by: ${judge.createdBy}`);
    console.log(`  Description: ${judge.description}`);
    console.log(`  MLflow Run: ${judge.mlflowRunId}`);
    
    if (judge.metadata.approvedBy) {
      console.log(`  Approved by: ${judge.metadata.approvedBy}`);
    }
    
    if (judge.metadata.changeReason) {
      console.log(`  Change reason: ${judge.metadata.changeReason}`);
    }
    
    if (judge.metadata.regulatoryTicket) {
      console.log(`  Regulatory ticket: ${judge.metadata.regulatoryTicket}`);
    }
    
    if (judge.metadata.deprecationReason) {
      console.log(`  Deprecation reason: ${judge.metadata.deprecationReason}`);
      console.log(`  Deprecated at: ${new Date(judge.metadata.deprecatedAt as number).toISOString()}`);
    }
    
    if (judge.performanceMetrics) {
      console.log(`  Performance:`);
      console.log(`    Total evaluations: ${judge.performanceMetrics.totalEvaluations}`);
      console.log(`    Avg latency: ${judge.performanceMetrics.avgLatency.toFixed(2)}ms`);
    }
    
    console.log('');
  });

  console.log('=== Compliance Report Summary ===\n');
  console.log('Audit Trail Features:');
  console.log('✓ Complete version history');
  console.log('✓ Who made each change and when');
  console.log('✓ Why each change was made');
  console.log('✓ Regulatory approval tracking');
  console.log('✓ A/B test validation before rollout');
  console.log('✓ Performance metrics per version');
  console.log('✓ MLflow run IDs for deep investigation');
  console.log('✓ Deprecation reasons and dates');
  
  console.log('\nRegulatory Benefits:');
  console.log('✓ GDPR compliance: Full data processing audit trail');
  console.log('✓ SOC 2: Change management documentation');
  console.log('✓ ISO 27001: Security control versioning');
  console.log('✓ HIPAA: Healthcare data protection tracking');
  console.log('✓ PCI DSS: Payment data security validation');
  
  console.log('\nMLflow Integration:');
  console.log('✓ All changes logged to MLflow');
  console.log('✓ Searchable and queryable audit trail');
  console.log('✓ Exportable for compliance reports');
  console.log('✓ Integration with existing ML governance');
}

main().catch(console.error);
