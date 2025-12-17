import { TOONObject } from '../types';

export class TOONParser {
  parse(input: string): TOONObject[] {
    const objects: TOONObject[] = [];
    const lines = input.split('\n');
    let currentObject: Partial<TOONObject> | null = null;
    let currentProperty: string | null = null;
    let propertyValue: string[] = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      if (trimmed.startsWith('@')) {
        if (currentObject && currentProperty) {
          this.setProperty(currentObject, currentProperty, propertyValue.join('\n'));
          propertyValue = [];
        }
        if (currentObject) {
          objects.push(currentObject as TOONObject);
        }

        const typeMatch = trimmed.match(/^@(\w+)(?:\s+(.+))?/);
        if (typeMatch) {
          currentObject = {
            type: typeMatch[1],
            properties: {},
            metadata: typeMatch[2] ? { identifier: typeMatch[2] } : {}
          };
          currentProperty = null;
        }
      } else if (trimmed.startsWith(':') && currentObject) {
        if (currentProperty) {
          this.setProperty(currentObject, currentProperty, propertyValue.join('\n'));
          propertyValue = [];
        }

        const propMatch = trimmed.match(/^:(\w+)(?:\s+(.+))?/);
        if (propMatch) {
          currentProperty = propMatch[1];
          if (propMatch[2]) {
            propertyValue.push(propMatch[2]);
          }
        }
      } else if (currentProperty && trimmed) {
        propertyValue.push(line);
      } else if (trimmed === '' && currentProperty) {
        propertyValue.push('');
      }
    }

    if (currentObject && currentProperty) {
      this.setProperty(currentObject, currentProperty, propertyValue.join('\n'));
    }
    if (currentObject) {
      objects.push(currentObject as TOONObject);
    }

    return objects;
  }

  private setProperty(obj: Partial<TOONObject>, key: string, value: string): void {
    if (!obj.properties) {
      obj.properties = {};
    }

    const trimmedValue = value.trim();
    
    if (trimmedValue.startsWith('[') && trimmedValue.endsWith(']')) {
      try {
        obj.properties[key] = JSON.parse(trimmedValue);
      } catch {
        obj.properties[key] = trimmedValue;
      }
    } else if (trimmedValue.startsWith('{') && trimmedValue.endsWith('}')) {
      try {
        obj.properties[key] = JSON.parse(trimmedValue);
      } catch {
        obj.properties[key] = trimmedValue;
      }
    } else if (trimmedValue === 'true' || trimmedValue === 'false') {
      obj.properties[key] = trimmedValue === 'true';
    } else if (!isNaN(Number(trimmedValue)) && trimmedValue !== '') {
      obj.properties[key] = Number(trimmedValue);
    } else {
      obj.properties[key] = trimmedValue;
    }
  }

  serialize(objects: TOONObject[]): string {
    const lines: string[] = [];

    for (const obj of objects) {
      const identifier = obj.metadata?.identifier ? ` ${obj.metadata.identifier}` : '';
      lines.push(`@${obj.type}${identifier}`);

      for (const [key, value] of Object.entries(obj.properties)) {
        if (typeof value === 'string' && value.includes('\n')) {
          lines.push(`:${key}`);
          lines.push(value);
        } else if (typeof value === 'object') {
          lines.push(`:${key} ${JSON.stringify(value)}`);
        } else {
          lines.push(`:${key} ${value}`);
        }
      }

      lines.push('');
    }

    return lines.join('\n');
  }

  toMessages(objects: TOONObject[]): Array<{ role: string; content: string }> {
    return objects
      .filter(obj => obj.type === 'message' || obj.type === 'msg')
      .map(obj => ({
        role: (obj.properties.role as string) || 'user',
        content: (obj.properties.content as string) || ''
      }));
  }

  fromMessages(messages: Array<{ role: string; content: string }>): TOONObject[] {
    return messages.map((msg, idx) => ({
      type: 'message',
      properties: {
        role: msg.role,
        content: msg.content
      },
      metadata: { index: idx }
    }));
  }
}

export const toonParser = new TOONParser();
