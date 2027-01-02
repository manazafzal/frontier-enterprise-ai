"""Compute only the last position's LM head; model weights and transformer unchanged."""
import argparse
import hashlib
from pathlib import Path
import onnx
from onnx import helper, TensorProto

SOURCE_SHA = '09235a3b1c135cd04ef570e5053b5c079e028078a2cc5f76ba6a251e91bf3296'


def sha(path):
    h = hashlib.sha256()
    with Path(path).open('rb') as f:
        for part in iter(lambda: f.read(1024 * 1024), b''):
            h.update(part)
    return h.hexdigest()


def main():
    p = argparse.ArgumentParser()
    p.add_argument('source', type=Path)
    p.add_argument('output', type=Path)
    args = p.parse_args()
    if sha(args.source) != SOURCE_SHA:
        raise ValueError('unexpected source model')
    model = onnx.load(args.source, load_external_data=False)
    graph = model.graph
    head = graph.node[-1]
    if head.op_type != 'MatMul' or list(head.output) != ['logits']:
        raise ValueError('unexpected final model head')
    hidden = head.input[0]
    head.input[0] = 'benchmark_last_hidden'
    graph.initializer.append(helper.make_tensor('benchmark_last_index', TensorProto.INT64, [1], [-1]))
    graph.node.insert(len(graph.node) - 1, helper.make_node('Gather', [hidden, 'benchmark_last_index'],
                      ['benchmark_last_hidden'], axis=1, name='benchmark_select_final_position'))
    shape = graph.output[0].type.tensor_type.shape
    shape.dim[1].ClearField('dim_param')
    shape.dim[1].dim_value = 1
    onnx.save(model, args.output)
    print(f'{sha(args.output)}  {args.output.name}')


if __name__ == '__main__':
    main()
