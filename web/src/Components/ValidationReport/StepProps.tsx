import { FormInstance } from 'antd';
import { FormMode } from '../../Definitions/Enums/formMode.enum';

export interface ValidationStepsProps {
  next?: () => void;
  prev?: () => void;
  form: FormInstance;
  current: number;
  countries?: string[];
  t: any;
  handleValuesUpdate: (val: any) => void;
  submitForm?: (appendixVals: any) => void;
  projectCategory?: string;
  cmaDetails?: any;
  existingFormValues?: any;
  formMode?: FormMode;
  disableFields?: boolean;
  // False when the PDD this report validates predates the safeguards screening section, so the
  // screening step lets the validator enter the screening instead of showing it read-only.
  pddScreeningAvailable?: boolean;
  documentId?: string; 
  handleLoading?: (val: boolean) => void;
}
